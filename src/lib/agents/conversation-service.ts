import "server-only";
import { tenantDb } from "@/lib/tenant-context";
import { withTenant } from "@/lib/db/tenant";
import { agentChatMessages, agentRuns, agentTestMessages, aiAgents } from "@/db/schema";
import { and, asc, desc, eq } from "drizzle-orm";
import type { ChatTurn } from "./providers";
import { resolveProviderKey } from "./provider-service";
import { buildSystem, executeRun, startRun } from "./run-service";
import { buildToolset } from "./tools/registry";
import { isUuid, MAX_TEST_MESSAGE } from "./meta";

/**
 * Conversas 1 a 1 entre o dono e um agente. Há duas, com a mesma mecânica e
 * tabelas separadas:
 *  - "teste": a aba Testar, um sandbox sem ferramentas;
 *  - "chat": o chat privado do PM (as ferramentas entram nas próximas etapas).
 * Só o dono acessa (toda consulta confere ai_agents.owner_id).
 * Multi-tenant: filtro explícito da organização do contexto em toda consulta.
 */

export type ConvoKind = "teste" | "chat";

/** Quantas mensagens anteriores vão como contexto. */
const HISTORY_WINDOW = 20;

// As duas tabelas têm as mesmas colunas (agent_id, author, body, run_id, created_at).
const TABLES = {
  teste: agentTestMessages,
  chat: agentChatMessages as unknown as typeof agentTestMessages,
} as const;

const CONTEXT: Record<ConvoKind, string> = {
  teste: "Nesta conversa de teste você não tem acesso a ferramentas nem a dados das plataformas.",
  chat:
    "Este é o chat privado com o gerente de projetos que criou você. " +
    "Você não tem acesso a dados das plataformas de anúncio; só às ferramentas listadas, se houver.",
};

export interface ConvoMessageDTO {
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
/** Nome antigo, usado pelo componente da aba Testar. */
export type TestMessageDTO = ConvoMessageDTO;

export async function listConversation(kind: ConvoKind, ownerId: string, agentId: string): Promise<ConvoMessageDTO[]> {
  const t = TABLES[kind];
  if (!isUuid(agentId)) return [];
  const rows = await tenantDb((tx, orgId) =>
    tx
      .select({ m: t, run: agentRuns })
      .from(t)
      .innerJoin(aiAgents, eq(aiAgents.id, t.agentId))
      .leftJoin(agentRuns, eq(agentRuns.id, t.runId))
      .where(
        and(
          eq(t.organizationId, orgId),
          eq(t.agentId, agentId),
          eq(aiAgents.ownerId, ownerId),
          eq(aiAgents.organizationId, orgId),
        ),
      )
      .orderBy(asc(t.createdAt)),
  );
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

export async function clearConversation(kind: ConvoKind, ownerId: string, agentId: string): Promise<boolean> {
  if (!isUuid(agentId)) return false;
  return tenantDb(async (tx, orgId) => {
    const [agent] = await tx
      .select({ id: aiAgents.id })
      .from(aiAgents)
      .where(and(eq(aiAgents.id, agentId), eq(aiAgents.ownerId, ownerId), eq(aiAgents.organizationId, orgId)))
      .limit(1);
    if (!agent) return false;
    // O log de execuções (agent_runs) é preservado; só a conversa é limpa.
    const t = TABLES[kind];
    await tx.delete(t).where(and(eq(t.agentId, agentId), eq(t.organizationId, orgId)));
    return true;
  });
}

export async function sendConversationMessage(
  kind: ConvoKind,
  ownerId: string,
  agentId: string,
  rawMessage: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const t = TABLES[kind];
  if (!isUuid(agentId)) return { ok: false, error: "Agente não encontrado." };
  if (typeof rawMessage !== "string") return { ok: false, error: "Mensagem inválida." };
  const message = rawMessage.trim();
  if (!message) return { ok: false, error: "Escreva a mensagem." };
  if (message.length > MAX_TEST_MESSAGE) {
    return { ok: false, error: `A mensagem pode ter até ${MAX_TEST_MESSAGE} caracteres.` };
  }

  const [agent] = await tenantDb((tx, orgId) =>
    tx
      .select()
      .from(aiAgents)
      .where(and(eq(aiAgents.id, agentId), eq(aiAgents.ownerId, ownerId), eq(aiAgents.organizationId, orgId)))
      .limit(1),
  );
  if (!agent) return { ok: false, error: "Agente não encontrado." };
  const orgId = agent.organizationId;
  if (!agent.isActive) return { ok: false, error: "O agente está pausado. Ative-o para conversar." };
  if (!agent.providerId) return { ok: false, error: "Escolha uma chave de IA para o agente." };

  const key = await resolveProviderKey(ownerId, agent.providerId);
  if (!key) return { ok: false, error: "A chave de IA do agente não foi encontrada ou está ilegível." };

  // Histórico antes de gravar a mensagem nova.
  const previous = await withTenant(orgId, (tx) =>
    tx
      .select()
      .from(t)
      .where(and(eq(t.agentId, agentId), eq(t.organizationId, orgId)))
      .orderBy(desc(t.createdAt))
      .limit(HISTORY_WINDOW),
  );
  const history: ChatTurn[] = previous.reverse().map((m) => ({
    role: m.author === "agente" ? "assistant" : "user",
    content: m.body,
  }));
  // A conversa precisa começar pelo usuário.
  while (history.length && history[0].role !== "user") history.shift();

  const run = await startRun({
    agent,
    provider: key.provider,
    origin: kind === "teste" ? "teste" : "chat",
    triggeredBy: ownerId,
    input: message,
    // A mensagem nunca fica gravada sem a execução correspondente.
    inTx: async (tx) => {
      await tx.insert(t).values({ organizationId: orgId, agentId, author: "usuario", body: message });
    },
  });
  if ("limit" in run) return { ok: false, error: run.limit };

  // A aba Testar é um sandbox sem ferramentas; o chat privado usa as ferramentas do agente.
  const tooling =
    kind === "chat"
      ? await buildToolset({
          agent,
          runId: run.id,
          callerIsOwner: true,
          activeClientId: null,
          allowActions: true,
          triggeredBy: { userId: ownerId, name: null, origin: "chat" },
        })
      : null;
  const res = await executeRun({
    runId: run.id,
    agent,
    key,
    system: buildSystem(agent, CONTEXT[kind]),
    messages: [...history, { role: "user", content: message }],
    tooling,
  });
  if (!res.ok) return res;
  await withTenant(orgId, (tx) =>
    tx.insert(t).values({ organizationId: orgId, agentId, author: "agente", body: res.text, runId: run.id }),
  );
  return { ok: true };
}

// Nomes usados pela aba Testar (comportamento inalterado).
export const listTestMessages = (ownerId: string, agentId: string) => listConversation("teste", ownerId, agentId);
export const clearTestMessages = (ownerId: string, agentId: string) => clearConversation("teste", ownerId, agentId);
export const runTestMessage = (ownerId: string, agentId: string, message: string) =>
  sendConversationMessage("teste", ownerId, agentId, message);

/** Última mensagem do chat privado de cada agente do dono (para a lista lateral). */
export async function lastChatPreviews(ownerId: string): Promise<Map<string, { body: string; at: string }>> {
  const rows = await tenantDb((tx, orgId) =>
    tx
      .selectDistinctOn([agentChatMessages.agentId], {
        agentId: agentChatMessages.agentId,
        body: agentChatMessages.body,
        createdAt: agentChatMessages.createdAt,
      })
      .from(agentChatMessages)
      .innerJoin(aiAgents, eq(aiAgents.id, agentChatMessages.agentId))
      .where(
        and(
          eq(agentChatMessages.organizationId, orgId),
          eq(aiAgents.ownerId, ownerId),
          eq(aiAgents.organizationId, orgId),
        ),
      )
      .orderBy(agentChatMessages.agentId, desc(agentChatMessages.createdAt)),
  );
  return new Map(rows.map((r) => [r.agentId, { body: r.body, at: r.createdAt.toISOString() }]));
}
