import "server-only";
import { db } from "@/db";
import { agentRuns, agentSchedules, aiAgents, users, type AgentRunStatus } from "@/db/schema";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { getProvider, ProviderError, type ChatTurn } from "./providers";
import { parseLimits } from "./agent-service";

/**
 * Núcleo das execuções do agente: reserva (limite diário atômico), chamada ao
 * provedor e fechamento. Toda execução vira uma linha em `agent_runs` — sucesso
 * ou erro — e um erro do provedor nunca derruba a página: volta como mensagem
 * legível. As conversas (teste, chat privado, chat da equipe) ficam em
 * conversation-service.ts e team-chat-service.ts.
 */

/** Execução "executando" há mais tempo que isso foi interrompida (ex: timeout). */
const STALE_MS = 10 * 60 * 1000;

export type AgentRow = typeof aiAgents.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function buildSystem(agent: AgentRow, context: string): string {
  const parts = [agent.instructions.trim()];
  if (agent.personality?.trim()) parts.push(`Personalidade e estilo:\n${agent.personality.trim()}`);
  parts.push(
    "Contexto: você é um agente de IA dentro do OxfordOS, sistema interno da Oxford " +
      `(agência de marketing digital). Responda em português do Brasil. ${context}`,
  );
  return parts.join("\n\n");
}

/**
 * Reserva uma execução: confere o limite diário e grava a linha em `agent_runs`
 * numa transação com trava por agente. Duas chamadas simultâneas não passam
 * juntas do limite; `inTx` grava junto o que precisa nascer com a execução
 * (ex: a mensagem do teste). Devolve null se o limite foi atingido.
 */
export async function startRun(args: {
  agent: AgentRow;
  provider: string;
  origin: "teste" | "agendada" | "chat";
  triggeredBy: string | null;
  scheduleId?: string | null;
  /** Chat da equipe onde o agente foi chamado (para o indicador "digitando…"). */
  clientId?: string | null;
  input: string;
  inTx?: (tx: Tx) => Promise<void>;
}): Promise<{ id: string } | null> {
  const { maxRunsPerDay } = parseLimits(args.agent.limits);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${args.agent.id}))`);
    if (maxRunsPerDay) {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(agentRuns)
        .where(and(eq(agentRuns.agentId, args.agent.id), gte(agentRuns.startedAt, since)));
      if (n >= maxRunsPerDay) return null;
    }
    if (args.inTx) await args.inTx(tx);
    const [row] = await tx
      .insert(agentRuns)
      .values({
        agentId: args.agent.id,
        triggeredBy: args.triggeredBy,
        scheduleId: args.scheduleId ?? null,
        clientId: args.clientId ?? null,
        origin: args.origin,
        provider: args.provider,
        model: args.agent.model,
        input: args.input,
      })
      .returning({ id: agentRuns.id });
    return row;
  });
}

export function limitMessage(agent: AgentRow): string {
  return `Limite de ${parseLimits(agent.limits).maxRunsPerDay} execuções nas últimas 24h atingido.`;
}

/** Chama o provedor e fecha a execução (sucesso ou erro). Nunca lança. */
export async function executeRun(args: {
  runId: string;
  agent: AgentRow;
  key: { provider: Parameters<typeof getProvider>[0]; apiKey: string };
  system: string;
  messages: ChatTurn[];
}): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  try {
    const result = await getProvider(args.key.provider).chat({
      apiKey: args.key.apiKey,
      model: args.agent.model,
      system: args.system,
      messages: args.messages,
    });
    const text = result.text || "(resposta vazia)";
    await db
      .update(agentRuns)
      .set({
        status: "concluida",
        output: text,
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
        finishedAt: new Date(),
      })
      .where(eq(agentRuns.id, args.runId));
    return { ok: true, text };
  } catch (err) {
    const error = err instanceof ProviderError ? err.message : "Erro inesperado ao executar o agente.";
    if (!(err instanceof ProviderError)) console.error("[agentes] falha na execução", args.runId, err);
    await db
      .update(agentRuns)
      .set({ status: "erro", error, finishedAt: new Date() })
      .where(eq(agentRuns.id, args.runId));
    return { ok: false, error };
  }
}

export interface RunDTO {
  id: string;
  origin: string;
  scheduleName: string | null;
  /** Quem acionou (chat da equipe pode ser um colega do dono); null = agendador/sistema. */
  triggeredByName: string | null;
  status: AgentRunStatus | "interrompida";
  provider: string | null;
  model: string | null;
  input: string | null;
  output: string | null;
  error: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
}

export async function listRuns(ownerId: string, agentId: string, limit = 50): Promise<RunDTO[]> {
  const rows = await db
    .select({ r: agentRuns, scheduleName: agentSchedules.name, triggeredByName: users.name })
    .from(agentRuns)
    .innerJoin(aiAgents, eq(aiAgents.id, agentRuns.agentId))
    .leftJoin(agentSchedules, eq(agentSchedules.id, agentRuns.scheduleId))
    .leftJoin(users, eq(users.id, agentRuns.triggeredBy))
    .where(and(eq(agentRuns.agentId, agentId), eq(aiAgents.ownerId, ownerId)))
    .orderBy(desc(agentRuns.startedAt))
    .limit(limit);
  const now = Date.now();
  return rows.map(({ r, scheduleName, triggeredByName }) => {
    const stale = r.status === "executando" && now - r.startedAt.getTime() > STALE_MS;
    return {
      id: r.id,
      origin: r.origin,
      scheduleName,
      triggeredByName,
      status: stale ? "interrompida" : (r.status as AgentRunStatus),
      provider: r.provider,
      model: r.model,
      input: r.input,
      output: r.output,
      error: r.error,
      tokensIn: r.tokensIn,
      tokensOut: r.tokensOut,
      startedAt: r.startedAt.toISOString(),
      finishedAt: r.finishedAt?.toISOString() ?? null,
      durationMs: r.finishedAt ? r.finishedAt.getTime() - r.startedAt.getTime() : null,
    };
  });
}
