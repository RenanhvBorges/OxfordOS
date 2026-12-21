import "server-only";
import { db } from "@/db";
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
 */

export const SLA_BUSINESS_MINUTES = 24 * 60;

/** Avisos de prazo: minutos úteis restantes → estágio gravado em `slaStage`. */
const REMINDERS = [
  { stage: 1, atMost: 12 * 60, label: "faltam 12 horas úteis" },
  { stage: 2, atMost: 3 * 60, label: "faltam 3 horas úteis" },
  { stage: 3, atMost: 15, label: "faltam 15 minutos" },
  { stage: 4, atMost: 0, label: "o prazo de resposta encerrou" },
] as const;

/** Quem recebe os avisos: o PM do cliente; sem PM, todos os admins ativos. */
async function recipientsFor(clientId: string): Promise<string[]> {
  const [c] = await db
    .select({ pmId: clients.pmId })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (c?.pmId) {
    const [pm] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, c.pmId), eq(users.isActive, true)))
      .limit(1);
    if (pm) return [pm.id];
  }
  const admins = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isAdmin, true), eq(users.isActive, true)));
  return admins.map((a) => a.id);
}

const MAX_SUBJECT = 140;
const MAX_BODY = 5000;

export type TicketResult = { ok: true; id: string } | { ok: false; error: string };

export async function createTicket(params: {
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
  const ticket = await db.transaction(async (tx) => {
    const [t] = await tx
      .insert(supportTickets)
      .values({
        clientId: params.clientId,
        openedByClientUserId: params.clientUserId,
        openedByName: params.clientUserName,
        subject,
        category: parseCategory(params.category),
        dueAt: addBusinessMinutes(now, SLA_BUSINESS_MINUTES),
      })
      .returning();
    await tx.insert(ticketMessages).values({
      ticketId: t.id,
      authorType: "cliente",
      clientUserId: params.clientUserId,
      authorName: params.clientUserName,
      body,
    });
    return t;
  });

  const [client] = await db
    .select({ name: clients.name })
    .from(clients)
    .where(eq(clients.id, params.clientId))
    .limit(1);
  await notifyUsers(await recipientsFor(params.clientId), {
    kind: "chamado_novo",
    title: `Novo chamado de ${client?.name ?? "cliente"}`,
    body: `${subject} — responder em até 24 horas úteis.`,
    href: `/chamados/${ticket.id}`,
  });
  return { ok: true, id: ticket.id };
}

/** O cliente escreve de novo no chamado. Após uma resposta, reabre e renova o prazo. */
export async function addClientMessage(params: {
  ticketId: string;
  clientId: string;
  clientUserId: string;
  clientUserName: string;
  body: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const body = params.body.trim();
  if (!body) return { ok: false, error: "Escreva a mensagem." };
  if (body.length > MAX_BODY) return { ok: false, error: `A mensagem pode ter até ${MAX_BODY} caracteres.` };

  const [t] = await db
    .select()
    .from(supportTickets)
    .where(and(eq(supportTickets.id, params.ticketId), eq(supportTickets.clientId, params.clientId)))
    .limit(1);
  if (!t) return { ok: false, error: "Chamado não encontrado." };
  if (t.status === "encerrado") {
    return { ok: false, error: "Este chamado foi encerrado. Abra um novo chamado." };
  }

  const reopening = t.status === "respondido";
  await db.transaction(async (tx) => {
    await tx.insert(ticketMessages).values({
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
  });

  await notifyUsers(await recipientsFor(t.clientId), {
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
  const [c] = await db
    .select({ pmId: clients.pmId })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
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

  const [t] = await db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.id, params.ticketId))
    .limit(1);
  if (!t) return { ok: false, error: "Chamado não encontrado." };
  if (!(await canRespondToTicket(params.user, t.clientId))) {
    return { ok: false, error: "Só o PM do cliente (ou um administrador) responde chamados." };
  }
  if (t.status === "encerrado") return { ok: false, error: "Este chamado já foi encerrado." };

  const now = new Date();
  await db.transaction(async (tx) => {
    if (body) {
      await tx.insert(ticketMessages).values({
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
 */
export async function processSlaReminders(now = new Date()): Promise<number> {
  const open = await db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.status, "aberto"));

  let sent = 0;
  for (const t of open) {
    const remaining = businessMinutesBetween(now, t.dueAt);
    const target = slaStageFor(remaining);
    if (target <= t.slaStage) continue;

    const claimed = await db
      .update(supportTickets)
      .set({ slaStage: target })
      .where(and(eq(supportTickets.id, t.id), lt(supportTickets.slaStage, target), eq(supportTickets.status, "aberto")))
      .returning({ id: supportTickets.id });
    if (claimed.length === 0) continue; // outro processo já avisou

    const reminder = REMINDERS.find((r) => r.stage === target)!;
    const expired = target === 4;
    await notifyUsers(await recipientsFor(t.clientId), {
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

export async function listTicketsForClient(clientId: string) {
  return db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.clientId, clientId))
    .orderBy(desc(supportTickets.createdAt));
}

/** Chamados que o colaborador enxerga (PM/gestor: só seus clientes; Head/CEO/COO: todos). */
export async function listTicketsForUser(user: CurrentUser, status?: TicketStatus) {
  const ids = await visibleClientIdsFor(user);
  if (ids !== "all" && ids.length === 0) return [];
  const conds = [
    ids === "all" ? undefined : inArray(supportTickets.clientId, ids),
    status ? eq(supportTickets.status, status) : undefined,
  ];
  return db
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
    .orderBy(asc(supportTickets.dueAt));
}

export async function openTicketCountForUser(user: CurrentUser): Promise<number> {
  const rows = await listTicketsForUser(user, "aberto");
  return rows.length;
}

export async function getTicketWithMessages(ticketId: string) {
  const [ticket] = await db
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
    .where(eq(supportTickets.id, ticketId))
    .limit(1);
  if (!ticket) return null;
  const messages = await db
    .select()
    .from(ticketMessages)
    .where(eq(ticketMessages.ticketId, ticketId))
    .orderBy(asc(ticketMessages.createdAt));
  return { ticket, messages };
}

