import "server-only";
import { aiAgents, chatMessages, chatReads, clients, users } from "@/db/schema";
import { resolveAppearance } from "./agents/appearance";
import { stripMarkdown } from "./agents/schedule-format";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { canAccessClient, listVisibleClients } from "./scope";
import type { CurrentUser } from "./session";
import { withTenant, type TenantTx } from "./db/tenant";

/**
 * Chat interno: um grupo por cliente. Participa quem tem acesso ao cliente
 * (mesma regra do resto do sistema: PM e Gestor de Tráfego só os clientes em
 * que estão elencados; Head/CEO/COO todos). Sem tempo real de verdade (a
 * hospedagem é serverless): a tela consulta novidades a cada poucos segundos.
 *
 * Multi-tenant: tudo roda na organização do usuário logado
 * (`withTenant(user.organizationId)`), com filtro explícito de organização.
 */

/** Quem lê/escreve no chat: id + organização (o `CurrentUser` serve). */
type ChatReader = Pick<CurrentUser, "id" | "organizationId">;

export const MAX_CHAT_BODY = 4000;
/** Quantas mensagens recentes a conversa carrega. */
export const CHAT_WINDOW = 150;

export interface ChatMessageDTO {
  id: string;
  userId: string | null;
  authorName: string;
  /** Vazio quando apagada. */
  body: string;
  deleted: boolean;
  createdAt: string;
  /** Mensagem postada por um agente de IA (selo "Agente" + avatar na cor dele). */
  agent: { seed: string; color: string } | null;
}

type AgentLook = { id: string; avatarSeed: string | null; color: string | null } | null;

function toDTO(m: typeof chatMessages.$inferSelect, agent: AgentLook = null): ChatMessageDTO {
  // agent_id vem preenchido só pelo executor dos agentes. Se o agente foi excluído
  // (join vazio), a mensagem continua marcada como de agente, com avatar neutro.
  const look = m.agentId
    ? agent
      ? resolveAppearance(agent)
      : { seed: "agente", color: "ardosia" }
    : null;
  return {
    agent: look,
    id: m.id,
    userId: m.userId,
    authorName: m.authorName,
    body: m.deletedAt ? "" : m.body,
    deleted: m.deletedAt !== null,
    createdAt: m.createdAt.toISOString(),
  };
}

export interface ChatSummary {
  clientId: string;
  clientName: string;
  unread: number;
  lastAt: string | null;
  lastPreview: string | null;
}

/** Não lidas por cliente (mensagens de outras pessoas depois da última leitura). */
async function unreadByClient(tx: TenantTx, orgId: string, userId: string, clientIds: string[]) {
  if (clientIds.length === 0) return new Map<string, number>();
  const rows = await tx
    .select({ clientId: chatMessages.clientId, n: sql<number>`count(*)::int` })
    .from(chatMessages)
    .innerJoin(users, eq(users.id, userId))
    .leftJoin(
      chatReads,
      and(
        eq(chatReads.clientId, chatMessages.clientId),
        eq(chatReads.userId, userId),
        eq(chatReads.organizationId, orgId),
      ),
    )
    .where(
      and(
        eq(chatMessages.organizationId, orgId),
        inArray(chatMessages.clientId, clientIds),
        isNull(chatMessages.deletedAt),
        sql`(${chatMessages.userId} is null or ${chatMessages.userId} <> ${userId})`,
        // Sem leitura registrada: só conta o que veio depois que a pessoa entrou.
        sql`${chatMessages.createdAt} > coalesce(${chatReads.lastReadAt}, ${users.createdAt})`,
      ),
    )
    .groupBy(chatMessages.clientId);
  return new Map(rows.map((r) => [r.clientId, r.n]));
}

/** Os chats que a pessoa enxerga (um por cliente), com não lidas e última mensagem. */
export async function listChatsForUser(user: CurrentUser): Promise<ChatSummary[]> {
  const visible = await listVisibleClients(user);
  const active = visible.filter((c) => c.isActive);
  const ids = active.map((c) => c.id);
  if (ids.length === 0) return [];

  const orgId = user.organizationId;
  const [unread, lasts] = await withTenant(orgId, async (tx) => [
    await unreadByClient(tx, orgId, user.id, ids),
    await tx
      .selectDistinctOn([chatMessages.clientId], {
        clientId: chatMessages.clientId,
        body: chatMessages.body,
        authorName: chatMessages.authorName,
        agentId: chatMessages.agentId,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.organizationId, orgId),
          inArray(chatMessages.clientId, ids),
          isNull(chatMessages.deletedAt),
        ),
      )
      .orderBy(chatMessages.clientId, desc(chatMessages.createdAt)),
  ] as const);
  const lastBy = new Map(lasts.map((l) => [l.clientId, l]));

  return active
    .map((c) => {
      const last = lastBy.get(c.id);
      return {
        clientId: c.id,
        clientName: c.name,
        unread: unread.get(c.id) ?? 0,
        lastAt: last ? last.createdAt.toISOString() : null,
        // Mensagens de agente vêm em markdown: a prévia mostra só o texto.
        lastPreview: last
          ? `${last.authorName.split(" ")[0]}: ${last.agentId ? stripMarkdown(last.body) : last.body}`.slice(0, 80)
          : null,
      };
    })
    .sort((a, b) => {
      // Conversas mais recentes primeiro; sem mensagens, por nome.
      if (a.lastAt && b.lastAt) return b.lastAt.localeCompare(a.lastAt);
      if (a.lastAt) return -1;
      if (b.lastAt) return 1;
      return a.clientName.localeCompare(b.clientName, "pt-BR");
    });
}

/** Total de não lidas (contador do menu). */
export async function totalChatUnread(user: CurrentUser): Promise<number> {
  const visible = await listVisibleClients(user);
  const ids = visible.filter((c) => c.isActive).map((c) => c.id);
  if (ids.length === 0) return 0;
  const unread = await withTenant(user.organizationId, (tx) =>
    unreadByClient(tx, user.organizationId, user.id, ids),
  );
  let total = 0;
  for (const n of unread.values()) total += n;
  return total;
}

/** Mensagens do chat do cliente. Quem chama já checou `canAccessClient`. */
export async function listMessages(reader: ChatReader, clientId: string): Promise<ChatMessageDTO[]> {
  const orgId = reader.organizationId;
  const rows = await withTenant(orgId, (tx) => tx
    .select({
      m: chatMessages,
      agentId: aiAgents.id,
      avatarSeed: aiAgents.avatarSeed,
      color: aiAgents.color,
    })
    .from(chatMessages)
    // ATENÇÃO: este join mostra o agente a TODOS que acessam o chat do cliente. Só campos
    // visuais (avatar e cor) podem sair daqui: nunca instruções, chave, modelo ou dono.
    .leftJoin(aiAgents, and(eq(aiAgents.id, chatMessages.agentId), eq(aiAgents.organizationId, orgId)))
    .where(and(eq(chatMessages.organizationId, orgId), eq(chatMessages.clientId, clientId)))
    .orderBy(desc(chatMessages.createdAt))
    .limit(CHAT_WINDOW));
  return rows
    .reverse()
    .map((r) => toDTO(r.m, r.agentId ? { id: r.agentId, avatarSeed: r.avatarSeed, color: r.color } : null));
}

function markReadIn(tx: TenantTx, orgId: string, userId: string, clientId: string) {
  return tx
    .insert(chatReads)
    .values({ organizationId: orgId, clientId, userId, lastReadAt: new Date() })
    .onConflictDoUpdate({
      target: [chatReads.clientId, chatReads.userId],
      set: { lastReadAt: new Date() },
    });
}

/** Marca o chat como lido. Quem chama já checou `canAccessClient`. */
export async function markChatRead(reader: ChatReader, clientId: string) {
  await withTenant(reader.organizationId, (tx) =>
    markReadIn(tx, reader.organizationId, reader.id, clientId),
  );
}

export async function sendMessage(
  user: CurrentUser,
  clientId: string,
  rawBody: string,
): Promise<{ ok: true; message: ChatMessageDTO } | { ok: false; error: string }> {
  const body = rawBody.trim();
  if (!body) return { ok: false, error: "Escreva a mensagem." };
  if (body.length > MAX_CHAT_BODY) {
    return { ok: false, error: `A mensagem pode ter até ${MAX_CHAT_BODY} caracteres.` };
  }
  if (!user.isActive || !(await canAccessClient(user, clientId))) {
    return { ok: false, error: "Você não tem acesso ao chat deste cliente." };
  }
  const orgId = user.organizationId;
  const res = await withTenant(orgId, async (tx) => {
    const [client] = await tx
      .select({ isActive: clients.isActive })
      .from(clients)
      .where(and(eq(clients.id, clientId), eq(clients.organizationId, orgId)))
      .limit(1);
    if (!client) return { ok: false as const, error: "Cliente não encontrado." };
    if (!client.isActive) {
      return { ok: false as const, error: "Este cliente está inativo; o chat ficou somente leitura." };
    }

    const [row] = await tx
      .insert(chatMessages)
      .values({ organizationId: orgId, clientId, userId: user.id, authorName: user.name, body })
      .returning();
    // Quem escreve já leu até aqui.
    await markReadIn(tx, orgId, user.id, clientId);
    return { ok: true as const, message: toDTO(row) };
  });
  return res;
}

/** Apaga (logicamente) a própria mensagem; administradores apagam qualquer uma. */
export async function deleteMessage(
  user: CurrentUser,
  messageId: string,
): Promise<{ ok: true; clientId: string } | { ok: false; error: string }> {
  const orgId = user.organizationId;
  const [m] = await withTenant(orgId, (tx) =>
    tx
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.id, messageId), eq(chatMessages.organizationId, orgId)))
      .limit(1),
  );
  if (!m) return { ok: false, error: "Mensagem não encontrada." };
  if (!(await canAccessClient(user, m.clientId))) {
    return { ok: false, error: "Você não tem acesso ao chat deste cliente." };
  }
  if (m.userId !== user.id && !user.isAdmin) {
    return { ok: false, error: "Você só pode apagar as suas mensagens." };
  }
  await withTenant(orgId, (tx) =>
    tx
      .update(chatMessages)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(chatMessages.id, messageId),
          eq(chatMessages.organizationId, orgId),
          isNull(chatMessages.deletedAt),
        ),
      ),
  );
  return { ok: true, clientId: m.clientId };
}

