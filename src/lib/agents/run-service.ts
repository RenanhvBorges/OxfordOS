import "server-only";
import { db } from "@/db";
import { agentRuns, agentTestMessages, aiAgents, type AgentRunStatus } from "@/db/schema";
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
}

export async function listTestMessages(ownerId: string, agentId: string): Promise<TestMessageDTO[]> {
  const rows = await db
    .select({ m: agentTestMessages })
    .from(agentTestMessages)
    .innerJoin(aiAgents, eq(aiAgents.id, agentTestMessages.agentId))
    .where(and(eq(agentTestMessages.agentId, agentId), eq(aiAgents.ownerId, ownerId)))
    .orderBy(asc(agentTestMessages.createdAt));
  return rows.map(({ m }) => ({
    id: m.id,
    author: m.author === "agente" ? "agente" : "usuario",
    body: m.body,
    createdAt: m.createdAt.toISOString(),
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

function buildSystem(agent: typeof aiAgents.$inferSelect): string {
  const parts = [agent.instructions.trim()];
  if (agent.personality?.trim()) parts.push(`Personalidade e estilo:\n${agent.personality.trim()}`);
  parts.push(
    "Contexto: você é um agente de IA dentro do OxfordOS, sistema interno da Oxford " +
      "(agência de marketing digital). Responda em português do Brasil. Nesta conversa " +
      "de teste você não tem acesso a ferramentas nem a dados das plataformas.",
  );
  return parts.join("\n\n");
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

  const { maxRunsPerDay } = parseLimits(agent.limits);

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

  // Checagem do limite + gravação numa transação com trava por agente: duas
  // mensagens simultâneas não conseguem passar juntas do limite diário, e a
  // mensagem nunca fica gravada sem a execução correspondente.
  const started = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${agentId}))`);
    if (maxRunsPerDay) {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(agentRuns)
        .where(and(eq(agentRuns.agentId, agentId), gte(agentRuns.startedAt, since)));
      if (n >= maxRunsPerDay) return null;
    }
    await tx.insert(agentTestMessages).values({ agentId, author: "usuario", body: message });
    const [row] = await tx
      .insert(agentRuns)
      .values({
        agentId,
        triggeredBy: ownerId,
        origin: "teste",
        provider: key.provider,
        model: agent.model,
        input: message,
      })
      .returning({ id: agentRuns.id });
    return row;
  });
  if (!started) {
    return { ok: false, error: `Limite de ${maxRunsPerDay} execuções nas últimas 24h atingido.` };
  }
  const run = started;

  try {
    const result = await getProvider(key.provider).chat({
      apiKey: key.apiKey,
      model: agent.model,
      system: buildSystem(agent),
      messages: [...history, { role: "user", content: message }],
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
      .where(eq(agentRuns.id, run.id));
    await db.insert(agentTestMessages).values({ agentId, author: "agente", body: text, runId: run.id });
    return { ok: true };
  } catch (err) {
    const error = err instanceof ProviderError ? err.message : "Erro inesperado ao executar o agente.";
    if (!(err instanceof ProviderError)) console.error("[agentes] falha na execução", run.id, err);
    await db
      .update(agentRuns)
      .set({ status: "erro", error, finishedAt: new Date() })
      .where(eq(agentRuns.id, run.id));
    return { ok: false, error };
  }
}

export interface RunDTO {
  id: string;
  origin: string;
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
    .select({ r: agentRuns })
    .from(agentRuns)
    .innerJoin(aiAgents, eq(aiAgents.id, agentRuns.agentId))
    .where(and(eq(agentRuns.agentId, agentId), eq(aiAgents.ownerId, ownerId)))
    .orderBy(desc(agentRuns.startedAt))
    .limit(limit);
  const now = Date.now();
  return rows.map(({ r }) => {
    const stale = r.status === "executando" && now - r.startedAt.getTime() > STALE_MS;
    return {
      id: r.id,
      origin: r.origin,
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
