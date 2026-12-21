import "server-only";
import { withTenant, type TenantTx } from "@/lib/db/tenant";
import { listOperatingOrgIds } from "./org-members";
import { isMemberOfCurrentOrg } from "./queries";
import {
  clients,
  supportTickets,
  ticketMessages,
  users,
  type TicketStatus,
} from "@/db/schema";
import { and, asc, desc, eq, inArray, lt } from "drizzle-orm";
import { addBusinessMinutes, businessMinutesBetween, formatBusinessMinutes } from "./business-hours";
import { notifyUsers } from "./notification-service";
import { parseCategory } from "./ticket-meta";
import { visibleClientIdsFor } from "./scope";
import type { CurrentUser } from "./session";
import { log } from "@/lib/log";

/**
 * Chamados do portal: o cliente pede algo à Oxford e o PM responde em até
 * 24 horas úteis. O PM é avisado ao receber o chamado e quando faltam 12h, 3h
 * e 15min e quando o prazo encerra (avisos in-app, sem e-mail — D20).
 *
 * Multi-tenant (Fase 2): funções do portal recebem a organização do cliente
 * logado (`CurrentClient.organizationId`); as do Modo Interno usam a do
 * colaborador (`user.organizationId`); o aviso de prazo percorre as
 * organizações em operação. Inserts gravam `organizationId` explícito (o
 * DEFAULT da coluna ainda é a Oxford). Avisos (`notifyUsers`) saem DEPOIS da
 * transação.
 */

export const SLA_BUSINESS_MINUTES = 24 * 60;

/** Avisos de prazo: minutos úteis restantes → estágio gravado em `slaStage`. */
const REMINDERS = [
  { stage: 1, atMost: 12 * 60, label: "faltam 12 horas úteis" },
  { stage: 2, atMost: 3 * 60, label: "faltam 3 horas úteis" },
  { stage: 3, atMost: 15, label: "faltam 15 minutos" },
  { stage: 4, atMost: 0, label: "o prazo de resposta encerrou" },
] as const;

/**
 * Quem recebe os avisos: o PM do cliente; sem PM, os admins ativos DA
 * ORGANIZAÇÃO da transação (`users` é global: sem o filtro de filiação, o
 * chamado de uma agência avisaria os admins de outra).
 */
async function recipientsFor(tx: TenantTx, clientId: string): Promise<string[]> {
  const [c] = await tx
    .select({ pmId: clients.pmId })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (c?.pmId) {
    const [pm] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, c.pmId), eq(users.isActive, true), isMemberOfCurrentOrg))
      .limit(1);
    if (pm) return [pm.id];
  }
  const admins = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isAdmin, true), eq(users.isActive, true), isMemberOfCurrentOrg));
  return admins.map((a) => a.id);
}

const MAX_SUBJECT = 140;
const MAX_BODY = 5000;

export type TicketResult = { ok: true; id: string } | { ok: false; error: string };

export async function createTicket(params: {
  /** Organização do cliente logado no portal. */
  organizationId: string;
  clientId: string;
  clientUserId: string;
  clientUserName: string;
  subject: string;
  category: string;
  body: string;
}): Promise<TicketResult> {
  const subject = params.subject.trim();
  const body = params.body.trim();
  if (!subject) return { ok: false, error: "Informe o assunto do chamado." };
  if (!body) return { ok: false, error: "Descreva o que você precisa." };
  if (subject.length > MAX_SUBJECT) return { ok: false, error: `O assunto pode ter até ${MAX_SUBJECT} caracteres.` };
  if (body.length > MAX_BODY) return { ok: false, error: `A descrição pode ter até ${MAX_BODY} caracteres.` };

  const now = new Date();
  const orgId = params.organizationId;
  const created = await withTenant(orgId, async (tx) => {
    const [client] = await tx
      .select({ name: clients.name })
      .from(clients)
      .where(and(eq(clients.id, params.clientId), eq(clients.organizationId, orgId)))
      .limit(1);
    if (!client) return null;
    const [t] = await tx
      .insert(supportTickets)
      .values({
        organizationId: orgId,
        clientId: params.clientId,
        openedByClientUserId: params.clientUserId,
        openedByName: params.clientUserName,
        subject,
        category: parseCategory(params.category),
        dueAt: addBusinessMinutes(now, SLA_BUSINESS_MINUTES),
      })
      .returning();
    await tx.insert(ticketMessages).values({
      organizationId: orgId,
      ticketId: t.id,
      authorType: "cliente",
      clientUserId: params.clientUserId,
      authorName: params.clientUserName,
      body,
    });
    return { ticket: t, clientName: client.name, recipients: await recipientsFor(tx, params.clientId) };
  });
  if (!created) return { ok: false, error: "Cliente não encontrado." };
  const { ticket } = created;

  await notifyUsers(params.organizationId, created.recipients, {
    kind: "chamado_novo",
    title: `Novo chamado de ${created.clientName}`,
    body: `${subject} — responder em até 24 horas úteis.`,
    href: `/chamados/${ticket.id}`,
  });
  return { ok: true, id: ticket.id };
}

/** O cliente escreve de novo no chamado. Após uma resposta, reabre e renova o prazo. */
export async function addClientMessage(params: {
  /** Organização do cliente logado no portal. */
  organizationId: string;
  ticketId: string;
  clientId: string;
  clientUserId: string;
  clientUserName: string;
  body: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const body = params.body.trim();
  if (!body) return { ok: false, error: "Escreva a mensagem." };
  if (body.length > MAX_BODY) return { ok: false, error: `A mensagem pode ter até ${MAX_BODY} caracteres.` };

  const orgId = params.organizationId;
  const res = await withTenant(orgId, async (tx) => {
    const [t] = await tx
      .select()
      .from(supportTickets)
      .where(
        and(
          eq(supportTickets.id, params.ticketId),
          eq(supportTickets.organizationId, orgId),
          eq(supportTickets.clientId, params.clientId),
        ),
      )
      .limit(1);
    if (!t) return { ok: false as const, error: "Chamado não encontrado." };
    if (t.status === "encerrado") {
      return { ok: false as const, error: "Este chamado foi encerrado. Abra um novo chamado." };
    }

    const reopening = t.status === "respondido";
    await tx.insert(ticketMessages).values({
      organizationId: orgId,
      ticketId: t.id,
      authorType: "cliente",
      clientUserId: params.clientUserId,
      authorName: params.clientUserName,
      body,
    });
    await tx
      .update(supportTickets)
      .set(
        reopening
          ? {
              status: "aberto",
              dueAt: addBusinessMinutes(new Date(), SLA_BUSINESS_MINUTES),
              slaStage: 0,
              updatedAt: new Date(),
            }
          : { updatedAt: new Date() },
      )
      .where(eq(supportTickets.id, t.id));
    return { ok: true as const, t, reopening, recipients: await recipientsFor(tx, t.clientId) };
  });
  if (!res.ok) return res;
  const { t, reopening } = res;

  await notifyUsers(orgId, res.recipients, {
    kind: "chamado_mensagem",
    title: `Nova mensagem no chamado: ${t.subject}`,
    body: reopening
      ? `${params.clientUserName} respondeu — novo prazo de 24 horas úteis.`
      : `${params.clientUserName} acrescentou uma mensagem.`,
    href: `/chamados/${t.id}`,
  });
  return { ok: true };
}

/** Pode responder/encerrar: PM do cliente, admin ou quem vê toda a empresa (COO). */
export async function canRespondToTicket(user: CurrentUser, clientId: string): Promise<boolean> {
  if (!user.isActive) return false;
  if (user.isAdmin || user.permissions.has("tarefas.ver_todas")) return true;
  const [c] = await withTenant(user.organizationId, (tx) =>
    tx
      .select({ pmId: clients.pmId })
      .from(clients)
      .where(and(eq(clients.id, clientId), eq(clients.organizationId, user.organizationId)))
      .limit(1),
  );
  return c?.pmId === user.id;
}

export async function addTeamReply(params: {
  ticketId: string;
  user: CurrentUser;
  body: string;
  close: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const body = params.body.trim();
  if (!body && !params.close) return { ok: false, error: "Escreva a resposta." };
  if (body.length > MAX_BODY) return { ok: false, error: `A resposta pode ter até ${MAX_BODY} caracteres.` };

  const orgId = params.user.organizationId;
  const [t] = await withTenant(orgId, (tx) =>
    tx
      .select()
      .from(supportTickets)
      .where(and(eq(supportTickets.id, params.ticketId), eq(supportTickets.organizationId, orgId)))
      .limit(1),
  );
  if (!t) return { ok: false, error: "Chamado não encontrado." };
  if (!(await canRespondToTicket(params.user, t.clientId))) {
    return { ok: false, error: "Só o PM do cliente (ou um administrador) responde chamados." };
  }
  if (t.status === "encerrado") return { ok: false, error: "Este chamado já foi encerrado." };

  const now = new Date();
  await withTenant(orgId, async (tx) => {
    if (body) {
      await tx.insert(ticketMessages).values({
        organizationId: orgId,
        ticketId: t.id,
        authorType: "equipe",
        userId: params.user.id,
        authorName: params.user.name,
        body,
      });
    }
    await tx
      .update(supportTickets)
      .set({
        status: params.close ? "encerrado" : "respondido",
        firstResponseAt: t.firstResponseAt ?? now,
        closedAt: params.close ? now : null,
        updatedAt: now,
      })
      .where(eq(supportTickets.id, t.id));
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Prazo: avisos ao PM
// ---------------------------------------------------------------------------

/** Estágio de aviso para o tempo útil restante (0 = ainda sem aviso). */
export function slaStageFor(remainingMinutes: number): number {
  let stage = 0;
  for (const r of REMINDERS) if (remainingMinutes <= r.atMost) stage = r.stage;
  return stage;
}

/**
 * Envia os avisos de prazo pendentes. Idempotente e seguro com chamadas
 * concorrentes: o estágio sobe com UPDATE condicional, então cada aviso sai
 * uma única vez. Se o sistema ficou sem uso, avisa só o estágio mais urgente
 * já atingido (sem despejar 3 avisos de uma vez).
 *
 * Percorre as organizações em operação, cada uma nas suas transações; a falha
 * de uma não impede as outras.
 */
export async function processSlaReminders(now = new Date()): Promise<number> {
  const orgIds = await listOperatingOrgIds();
  if (orgIds.length === 0) log.warn("avisos de prazo: nenhuma organização em operação");
  let sent = 0;
  for (const orgId of orgIds) {
    try {
      sent += await processSlaRemindersForOrg(orgId, now);
    } catch (err) {
      log.error("avisos de prazo falharam numa organização", { orgId, err });
    }
  }
  return sent;
}

async function processSlaRemindersForOrg(orgId: string, now: Date): Promise<number> {
  const open = await withTenant(orgId, (tx) =>
    tx
      .select()
      .from(supportTickets)
      .where(and(eq(supportTickets.organizationId, orgId), eq(supportTickets.status, "aberto"))),
  );

  let sent = 0;
  for (const t of open) {
    const remaining = businessMinutesBetween(now, t.dueAt);
    const target = slaStageFor(remaining);
    if (target <= t.slaStage) continue;

    const recipients = await withTenant(orgId, async (tx) => {
      const claimed = await tx
        .update(supportTickets)
        .set({ slaStage: target })
        .where(
          and(
            eq(supportTickets.id, t.id),
            lt(supportTickets.slaStage, target),
            eq(supportTickets.status, "aberto"),
          ),
        )
        .returning({ id: supportTickets.id });
      if (claimed.length === 0) return null; // outro processo já avisou
      return recipientsFor(tx, t.clientId);
    });
    if (!recipients) continue;

    const reminder = REMINDERS.find((r) => r.stage === target)!;
    const expired = target === 4;
    await notifyUsers(orgId, recipients, {
      kind: expired ? "chamado_prazo_encerrado" : "chamado_prazo",
      title: expired
        ? `Prazo encerrado: ${t.subject}`
        : `Chamado: ${reminder.label} — ${t.subject}`,
      body: expired
        ? `O chamado de ${t.openedByName} passou das 24 horas úteis sem resposta.`
        : `Responda o chamado de ${t.openedByName} (restam ${formatBusinessMinutes(remaining)} úteis).`,
      href: `/chamados/${t.id}`,
    });
    sent++;
  }
  return sent;
}

let lastSlaRun = 0;
/** Roda os avisos no máximo 1x por minuto por instância (uso em `after()`). */
export async function processSlaRemindersIfDue() {
  const now = Date.now();
  if (now - lastSlaRun < 60_000) return;
  lastSlaRun = now;
  try {
    await processSlaReminders();
  } catch (err) {
    lastSlaRun = 0;
    log.error("Avisos de prazo falharam", { err });
  }
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

/** Chamados de um cliente (portal). */
export async function listTicketsForClient(organizationId: string, clientId: string) {
  return withTenant(organizationId, (tx) =>
    tx
      .select()
      .from(supportTickets)
      .where(
        and(
          eq(supportTickets.organizationId, organizationId),
          eq(supportTickets.clientId, clientId),
        ),
      )
      .orderBy(desc(supportTickets.createdAt)),
  );
}

/** Chamados que o colaborador enxerga (PM/gestor: só seus clientes; Head/CEO/COO: todos). */
export async function listTicketsForUser(user: CurrentUser, status?: TicketStatus) {
  const ids = await visibleClientIdsFor(user);
  if (ids !== "all" && ids.length === 0) return [];
  const conds = [
    eq(supportTickets.organizationId, user.organizationId),
    ids === "all" ? undefined : inArray(supportTickets.clientId, ids),
    status ? eq(supportTickets.status, status) : undefined,
  ];
  return withTenant(user.organizationId, (tx) =>
    tx
      .select({
        id: supportTickets.id,
        clientId: supportTickets.clientId,
        clientName: clients.name,
        subject: supportTickets.subject,
        category: supportTickets.category,
        status: supportTickets.status,
        openedByName: supportTickets.openedByName,
        dueAt: supportTickets.dueAt,
        createdAt: supportTickets.createdAt,
        updatedAt: supportTickets.updatedAt,
      })
      .from(supportTickets)
      .innerJoin(clients, eq(supportTickets.clientId, clients.id))
      .where(and(...conds))
      .orderBy(asc(supportTickets.dueAt)),
  );
}

export async function openTicketCountForUser(user: CurrentUser): Promise<number> {
  const rows = await listTicketsForUser(user, "aberto");
  return rows.length;
}

/** Chamado + mensagens, filtrado pela organização (e, no portal, pelo cliente). */
async function loadTicketWithMessages(
  organizationId: string,
  ticketId: string,
  clientId?: string,
) {
  return withTenant(organizationId, async (tx) => {
    const [ticket] = await tx
      .select({
        id: supportTickets.id,
        clientId: supportTickets.clientId,
        clientName: clients.name,
        subject: supportTickets.subject,
        category: supportTickets.category,
        status: supportTickets.status,
        openedByName: supportTickets.openedByName,
        dueAt: supportTickets.dueAt,
        firstResponseAt: supportTickets.firstResponseAt,
        createdAt: supportTickets.createdAt,
      })
      .from(supportTickets)
      .innerJoin(clients, eq(supportTickets.clientId, clients.id))
      .where(
        and(
          eq(supportTickets.id, ticketId),
          eq(supportTickets.organizationId, organizationId),
          clientId ? eq(supportTickets.clientId, clientId) : undefined,
        ),
      )
      .limit(1);
    if (!ticket) return null;
    const messages = await tx
      .select()
      .from(ticketMessages)
      .where(eq(ticketMessages.ticketId, ticketId))
      .orderBy(asc(ticketMessages.createdAt));
    return { ticket, messages };
  });
}

/** Modo Interno: o escopo por cliente continua sendo conferido pela página. */
export async function getTicketWithMessages(user: CurrentUser, ticketId: string) {
  return loadTicketWithMessages(user.organizationId, ticketId);
}

/** Portal: só chamado do próprio cliente (posse conferida na consulta). */
export async function getClientTicketWithMessages(
  organizationId: string,
  clientId: string,
  ticketId: string,
) {
  return loadTicketWithMessages(organizationId, ticketId, clientId);
}
