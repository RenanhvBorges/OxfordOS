import "server-only";
import { withTenant, type TenantTx } from "@/lib/db/tenant";
import { tenantDb } from "@/lib/tenant-context";
import { agentRuns, agentRunSteps, agentSchedules, aiAgents, users, type AgentRunStatus } from "@/db/schema";
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, not, sql } from "drizzle-orm";
import { getProvider, ProviderError, type ChatTurn } from "./providers";
import { parseLimits } from "./agent-service";
import type { Toolset } from "./tools/registry";
import { log } from "@/lib/log";

/** Laço de ferramentas: máximo de chamadas ao modelo e tempo total por execução. */
const TOOL_MAX_STEPS = 10;
const TOOL_DEADLINE_MS = 100_000;

/**
 * Núcleo das execuções do agente: reserva (limite diário atômico), chamada ao
 * provedor e fechamento. Toda execução vira uma linha em `agent_runs` — sucesso
 * ou erro — e um erro do provedor nunca derruba a página: volta como mensagem
 * legível. As conversas (teste, chat privado, chat da equipe) ficam em
 * conversation-service.ts e team-chat-service.ts.
 *
 * Multi-tenant: a execução é da organização do agente (`agent.organizationId`),
 * explícita em toda gravação. A chamada ao provedor de IA fica fora de transação.
 */

/** Execução "executando" há mais tempo que isso foi interrompida (ex: timeout). */
const STALE_MS = 10 * 60 * 1000;

export type AgentRow = typeof aiAgents.$inferSelect;
type Tx = TenantTx;

export function buildSystem(agent: AgentRow, context: string): string {
  const parts = [agent.instructions.trim()];
  if (agent.personality?.trim()) parts.push(`Personalidade e estilo:\n${agent.personality.trim()}`);
  parts.push(
    "Contexto: você é um agente de IA dentro do OxfordOS, sistema interno da Oxford " +
      `(agência de marketing digital). Responda em português do Brasil. ${context}`,
  );
  return parts.join("\n\n");
}

/** Chamadas de agente nos chats da equipe por pessoa por hora (protege a chave de IA do dono). */
export const CALLS_PER_HOUR = 20;
/** Execução "executando" há mais tempo que isso morreu (ex: timeout da função) e é encerrada como erro. */
const STALE_RUN_MS = 10 * 60 * 1000;

/**
 * Reserva uma execução: confere os limites e grava a linha em `agent_runs` numa
 * transação com travas (por agente e, nas chamadas de equipe, por pessoa), então
 * chamadas simultâneas não passam juntas de nenhum limite. `inTx` grava junto o que
 * precisa nascer com a execução (ex: a mensagem do teste).
 *
 * Limites:
 *  - do dono: `maxRunsPerDay` (teste, chat privado, agendamentos e chamadas dele mesmo);
 *  - de colegas: `maxTeamRunsPerDay`, cota à parte, para não esgotar o uso do dono;
 *  - por pessoa nos chats da equipe: CALLS_PER_HOUR (vale para o dono também).
 * Devolve `{ limit }` com a mensagem pronta quando algum limite foi atingido.
 */
export async function startRun(args: {
  agent: AgentRow;
  provider: string;
  origin: "teste" | "agendada" | "chat" | "tarefa";
  triggeredBy: string | null;
  scheduleId?: string | null;
  /** Chat da equipe onde o agente foi chamado (para o indicador "digitando…"). */
  clientId?: string | null;
  /** Presente quando é uma chamada no chat da equipe: quem chamou. */
  team?: { callerId: string };
  input: string;
  inTx?: (tx: Tx) => Promise<void>;
}): Promise<{ id: string } | { limit: string }> {
  const limits = parseLimits(args.agent.limits);
  const ownerId = args.agent.ownerId;
  const thirdParty = Boolean(args.team && args.team.callerId !== ownerId);
  const orgId = args.agent.organizationId;

  return withTenant(orgId, async (tx) => {
    // Sempre nesta ordem (agente, depois pessoa): evita impasse entre transações.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${args.agent.id}))`);
    if (args.team) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"u:" + args.team.callerId}))`);

    // Encerra execuções presas (processo morto no meio): não travam nada e o log fica fiel.
    await tx
      .update(agentRuns)
      .set({ status: "erro", error: "Execução interrompida (tempo esgotado).", finishedAt: new Date() })
      .where(
        and(
          eq(agentRuns.organizationId, orgId),
          eq(agentRuns.status, "executando"),
          lt(agentRuns.startedAt, new Date(Date.now() - STALE_RUN_MS)),
        ),
      );

    const day = new Date(Date.now() - 24 * 60 * 60 * 1000);
    // Chamada de colega no chat da equipe = origem chat, com cliente, feita por quem não é o dono.
    const isTeamCall = and(
      eq(agentRuns.origin, "chat"),
      isNotNull(agentRuns.clientId),
      sql`${agentRuns.triggeredBy} is distinct from ${ownerId}`,
    );

    if (args.team) {
      const hour = new Date(Date.now() - 60 * 60 * 1000);
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(agentRuns)
        .where(
          and(
            eq(agentRuns.organizationId, orgId),
            eq(agentRuns.triggeredBy, args.team.callerId),
            eq(agentRuns.origin, "chat"),
            isNotNull(agentRuns.clientId),
            gte(agentRuns.startedAt, hour),
          ),
        );
      if (n >= CALLS_PER_HOUR) {
        return { limit: `Você já chamou agentes ${CALLS_PER_HOUR} vezes na última hora. Tente mais tarde.` };
      }
    }

    if (thirdParty) {
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(agentRuns)
        .where(
          and(eq(agentRuns.organizationId, orgId), eq(agentRuns.agentId, args.agent.id), gte(agentRuns.startedAt, day), isTeamCall),
        );
      if (n >= limits.maxTeamRunsPerDay) {
        return { limit: `Este agente atingiu o limite de ${limits.maxTeamRunsPerDay} chamadas da equipe por dia.` };
      }
    } else if (limits.maxRunsPerDay) {
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(agentRuns)
        .where(
          and(
            eq(agentRuns.organizationId, orgId),
            eq(agentRuns.agentId, args.agent.id),
            gte(agentRuns.startedAt, day),
            not(isTeamCall!),
          ),
        );
      if (n >= limits.maxRunsPerDay) return { limit: limitMessage(args.agent) };
    }

    if (args.inTx) await args.inTx(tx);
    const [row] = await tx
      .insert(agentRuns)
      .values({
        organizationId: orgId,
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
  /** Ferramentas da etapa 2 (documentos, memória...). Sem isto, é uma conversa simples. */
  tooling?: Toolset | null;
}): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  try {
    const provider = getProvider(args.key.provider);
    let result: { text: string; tokensIn: number | null; tokensOut: number | null };
    let note = "";
    if (args.tooling) {
      const r = await provider.chatWithTools({
        apiKey: args.key.apiKey,
        model: args.agent.model,
        system: `${args.system}\n\n${args.tooling.contextNote}`,
        messages: args.messages,
        tools: args.tooling.tools,
        runTool: args.tooling.runTool,
        maxSteps: TOOL_MAX_STEPS,
        deadline: Date.now() + TOOL_DEADLINE_MS,
      });
      result = r;
      if (r.stoppedBy === "passos") note = "\n\n(Parei por atingir o limite de passos desta execução.)";
      if (r.stoppedBy === "tempo") note = "\n\n(Parei por atingir o tempo máximo desta execução.)";
    } else {
      result = await provider.chat({
        apiKey: args.key.apiKey,
        model: args.agent.model,
        system: args.system,
        messages: args.messages,
      });
    }
    const text = (result.text || "(resposta vazia)") + note;
    await closeRun(args.agent.organizationId, args.runId, {
      status: "concluida",
      output: text,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      finishedAt: new Date(),
    });
    return { ok: true, text };
  } catch (err) {
    const error = err instanceof ProviderError ? err.message : "Erro inesperado ao executar o agente.";
    if (!(err instanceof ProviderError)) log.error("[agentes] falha na execução", { runId: args.runId, err });
    await closeRun(args.agent.organizationId, args.runId, { status: "erro", error, finishedAt: new Date() });
    return { ok: false, error };
  }
}

/** Fecha a execução na organização do agente (transação curta, depois do provedor). */
function closeRun(orgId: string, runId: string, values: Partial<typeof agentRuns.$inferInsert>) {
  return withTenant(orgId, (tx) =>
    tx
      .update(agentRuns)
      .set(values)
      .where(and(eq(agentRuns.id, runId), eq(agentRuns.organizationId, orgId))),
  );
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
  /** Chamadas de ferramenta feitas na execução, em ordem. */
  steps: { idx: number; tool: string; input: string | null; output: string | null; ok: boolean; durationMs: number | null }[];
}

export async function listRuns(ownerId: string, agentId: string, limit = 50): Promise<RunDTO[]> {
  const { rows, stepRows } = await tenantDb(async (tx, orgId) => {
    const rows = await tx
      .select({ r: agentRuns, scheduleName: agentSchedules.name, triggeredByName: users.name })
      .from(agentRuns)
      .innerJoin(aiAgents, eq(aiAgents.id, agentRuns.agentId))
      .leftJoin(agentSchedules, eq(agentSchedules.id, agentRuns.scheduleId))
      .leftJoin(users, eq(users.id, agentRuns.triggeredBy))
      .where(
        and(
          eq(agentRuns.organizationId, orgId),
          eq(agentRuns.agentId, agentId),
          eq(aiAgents.ownerId, ownerId),
          eq(aiAgents.organizationId, orgId),
        ),
      )
      .orderBy(desc(agentRuns.startedAt))
      .limit(limit);
    const stepRows = rows.length
      ? await tx
          .select()
          .from(agentRunSteps)
          .where(
            and(
              eq(agentRunSteps.organizationId, orgId),
              inArray(agentRunSteps.runId, rows.map((x) => x.r.id)),
            ),
          )
          .orderBy(asc(agentRunSteps.idx))
      : [];
    return { rows, stepRows };
  });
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
      steps: stepRows
        .filter((st) => st.runId === r.id)
        .map((st) => ({ idx: st.idx, tool: st.tool, input: st.input, output: st.output, ok: st.ok, durationMs: st.durationMs })),
    };
  });
}
