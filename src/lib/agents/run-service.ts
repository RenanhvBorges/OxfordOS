import "server-only";
import { db } from "@/db";
import { agentRuns, agentSchedules, agentTestMessages, aiAgents, type AgentRunStatus } from "@/db/schema";
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import { getProvider, ProviderError, type ChatTurn } from "./providers";
import { resolveProviderKey } from "./provider-service";
import { parseLimits } from "./agent-service";
import { MAX_TEST_MESSAGE } from "./meta";

/**
 * Execuções do agente (fase 1: só a conversa de teste, sem ferramentas).
 * Toda execução vira uma linha em `agent_runs` — sucesso ou erro — e um erro
 * do provedor nunca derruba a página: volta como mensagem legível.
 */

/** Quantas mensagens anteriores da conversa de teste vão como contexto. */
const HISTORY_WINDOW = 20;
/** Execução "executando" há mais tempo que isso foi interrompida (ex: timeout). */
const STALE_MS = 10 * 60 * 1000;

export interface TestMessageDTO {
  id: string;
  author: "usuario" | "agente";
  body: string;
  createdAt: string;
  /** Dados da execução que gerou a resposta (só em mensagens do agente). */
  model: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  durationMs: number | null;
}

export async function listTestMessages(ownerId: string, agentId: string): Promise<TestMessageDTO[]> {
  const rows = await db
    .select({ m: agentTestMessages, run: agentRuns })
    .from(agentTestMessages)
    .innerJoin(aiAgents, eq(aiAgents.id, agentTestMessages.agentId))
    .leftJoin(agentRuns, eq(agentRuns.id, agentTestMessages.runId))
    .where(and(eq(agentTestMessages.agentId, agentId), eq(aiAgents.ownerId, ownerId)))
    .orderBy(asc(agentTestMessages.createdAt));
  return rows.map(({ m, run }) => ({
    id: m.id,
    author: m.author === "agente" ? "agente" : "usuario",
    body: m.body,
    createdAt: m.createdAt.toISOString(),
    model: run?.model ?? null,
    tokensIn: run?.tokensIn ?? null,
    tokensOut: run?.tokensOut ?? null,
    durationMs: run?.finishedAt ? run.finishedAt.getTime() - run.startedAt.getTime() : null,
  }));
}

export async function clearTestMessages(ownerId: string, agentId: string): Promise<boolean> {
  const [agent] = await db
    .select({ id: aiAgents.id })
    .from(aiAgents)
    .where(and(eq(aiAgents.id, agentId), eq(aiAgents.ownerId, ownerId)))
    .limit(1);
  if (!agent) return false;
  // O log de execuções (agent_runs) é preservado; só a conversa é limpa.
  await db.delete(agentTestMessages).where(eq(agentTestMessages.agentId, agentId));
  return true;
}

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
  origin: "teste" | "agendada";
  triggeredBy: string | null;
  scheduleId?: string | null;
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

export async function runTestMessage(
  ownerId: string,
  agentId: string,
  rawMessage: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const message = rawMessage.trim();
  if (!message) return { ok: false, error: "Escreva a mensagem." };
  if (message.length > MAX_TEST_MESSAGE) {
    return { ok: false, error: `A mensagem pode ter até ${MAX_TEST_MESSAGE} caracteres.` };
  }

  const [agent] = await db
    .select()
    .from(aiAgents)
    .where(and(eq(aiAgents.id, agentId), eq(aiAgents.ownerId, ownerId)))
    .limit(1);
  if (!agent) return { ok: false, error: "Agente não encontrado." };
  if (!agent.isActive) return { ok: false, error: "O agente está pausado. Ative-o para testar." };
  if (!agent.providerId) return { ok: false, error: "Escolha uma chave de IA para o agente." };

  const key = await resolveProviderKey(ownerId, agent.providerId);
  if (!key) return { ok: false, error: "A chave de IA do agente não foi encontrada ou está ilegível." };

  // Histórico antes de gravar a mensagem nova.
  const previous = await db
    .select()
    .from(agentTestMessages)
    .where(eq(agentTestMessages.agentId, agentId))
    .orderBy(desc(agentTestMessages.createdAt))
    .limit(HISTORY_WINDOW);
  const history: ChatTurn[] = previous.reverse().map((m) => ({
    role: m.author === "agente" ? "assistant" : "user",
    content: m.body,
  }));
  // A conversa precisa começar pelo usuário.
  while (history.length && history[0].role !== "user") history.shift();

  const run = await startRun({
    agent,
    provider: key.provider,
    origin: "teste",
    triggeredBy: ownerId,
    input: message,
    // A mensagem nunca fica gravada sem a execução correspondente.
    inTx: async (tx) => {
      await tx.insert(agentTestMessages).values({ agentId, author: "usuario", body: message });
    },
  });
  if (!run) return { ok: false, error: limitMessage(agent) };

  const res = await executeRun({
    runId: run.id,
    agent,
    key,
    system: buildSystem(
      agent,
      "Nesta conversa de teste você não tem acesso a ferramentas nem a dados das plataformas.",
    ),
    messages: [...history, { role: "user", content: message }],
  });
  if (!res.ok) return res;
  await db.insert(agentTestMessages).values({ agentId, author: "agente", body: res.text, runId: run.id });
  return { ok: true };
}

export interface RunDTO {
  id: string;
  origin: string;
  scheduleName: string | null;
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
    .select({ r: agentRuns, scheduleName: agentSchedules.name })
    .from(agentRuns)
    .innerJoin(aiAgents, eq(aiAgents.id, agentRuns.agentId))
    .leftJoin(agentSchedules, eq(agentSchedules.id, agentRuns.scheduleId))
    .where(and(eq(agentRuns.agentId, agentId), eq(aiAgents.ownerId, ownerId)))
    .orderBy(desc(agentRuns.startedAt))
    .limit(limit);
  const now = Date.now();
  return rows.map(({ r, scheduleName }) => {
    const stale = r.status === "executando" && now - r.startedAt.getTime() > STALE_MS;
    return {
      id: r.id,
      origin: r.origin,
      scheduleName,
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
