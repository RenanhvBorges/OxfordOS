import "server-only";
import { notifications } from "@/db/schema";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { withTenant } from "./db/tenant";

/** Notificações in-app (a plataforma não envia e-mail — decisão D20). */

export interface NotificationInput {
  kind: string;
  title: string;
  body?: string | null;
  href?: string | null;
}

/** Quem lê as próprias notificações: o usuário logado (id + organização). */
export interface NotificationReader {
  id: string;
  organizationId: string;
}

/**
 * Cria notificações para usuários da organização. A organização é sempre
 * explícita: quem chama já sabe de qual agência é o evento (chamado, tarefa,
 * agente) e o DEFAULT Oxford da coluna não pode decidir por ele.
 */
export async function notifyUsers(
  organizationId: string,
  userIds: string[],
  input: NotificationInput,
) {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return;
  await withTenant(organizationId, (tx) =>
    tx.insert(notifications).values(
      unique.map((userId) => ({
        organizationId,
        userId,
        kind: input.kind,
        title: input.title,
        body: input.body ?? null,
        href: input.href ?? null,
      })),
    ),
  );
}

/** Notificações do leitor, sempre dentro da organização dele. */
const ofReader = (r: NotificationReader) =>
  and(eq(notifications.organizationId, r.organizationId), eq(notifications.userId, r.id));

export async function unreadCount(reader: NotificationReader): Promise<number> {
  const [row] = await withTenant(reader.organizationId, (tx) =>
    tx
      .select({ n: count() })
      .from(notifications)
      .where(and(ofReader(reader), isNull(notifications.readAt))),
  );
  return row?.n ?? 0;
}

export async function listNotifications(reader: NotificationReader, limit = 100) {
  return withTenant(reader.organizationId, (tx) =>
    tx
      .select()
      .from(notifications)
      .where(ofReader(reader))
      .orderBy(desc(notifications.createdAt))
      .limit(limit),
  );
}

export async function markAllRead(reader: NotificationReader) {
  await withTenant(reader.organizationId, (tx) =>
    tx
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(ofReader(reader), isNull(notifications.readAt))),
  );
}

export async function markRead(reader: NotificationReader, id: string) {
  await withTenant(reader.organizationId, (tx) =>
    tx
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.id, id), ofReader(reader), isNull(notifications.readAt))),
  );
}

/** Marca como lidas as notificações que apontam para uma página (ao abri-la). */
export async function markReadByHref(reader: NotificationReader, href: string) {
  await withTenant(reader.organizationId, (tx) =>
    tx
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(ofReader(reader), eq(notifications.href, href), isNull(notifications.readAt))),
  );
}
