import "server-only";
import { db } from "@/db";
import {
  deliverables,
  deliverableLinks,
  approvalLog,
  tasks,
  taskActivity,
  clientUsers,
  type DeliverableStatus,
} from "@/db/schema";
import { eq, and, desc, inArray } from "drizzle-orm";

// Serviço de entregáveis e aprovações (Modo Cliente — seção 4 do PRD).

// ---------------------------------------------------------------------------
// Leituras
// ---------------------------------------------------------------------------

export async function listDeliverablesForTask(taskId: string) {
  return db
    .select()
    .from(deliverables)
    .where(eq(deliverables.taskId, taskId))
    .orderBy(desc(deliverables.createdAt));
}

export async function getDeliverableWithLinks(id: string) {
  const [deliverable] = await db
    .select()
    .from(deliverables)
    .where(eq(deliverables.id, id))
    .limit(1);
  if (!deliverable) return null;
  const links = await db
    .select()
    .from(deliverableLinks)
    .where(eq(deliverableLinks.deliverableId, id));
  return { deliverable, links };
}

/** Entregáveis de um cliente (para o portal), por status. */
export async function listDeliverablesForClient(
  clientId: string,
  statuses?: DeliverableStatus[],
) {
  const where = statuses
    ? and(eq(deliverables.clientId, clientId), inArray(deliverables.status, statuses))
    : eq(deliverables.clientId, clientId);
  const rows = await db
    .select()
    .from(deliverables)
    .where(where)
    .orderBy(desc(deliverables.createdAt));

  // Links de todos (poucos itens no MVP).
  const ids = rows.map((r) => r.id);
  const links =
    ids.length > 0
      ? await db
          .select()
          .from(deliverableLinks)
          .where(inArray(deliverableLinks.deliverableId, ids))
      : [];
  const linksBy = new Map<string, typeof links>();
  for (const l of links) {
    const arr = linksBy.get(l.deliverableId) ?? [];
    arr.push(l);
    linksBy.set(l.deliverableId, arr);
  }
  return rows.map((r) => ({ ...r, links: linksBy.get(r.id) ?? [] }));
}

/** Log imutável de decisões de um cliente (histórico do portal). */
export async function listDecisionLogForClient(clientId: string) {
  return db
    .select({
      id: approvalLog.id,
      decision: approvalLog.decision,
      comment: approvalLog.comment,
      decidedByName: approvalLog.decidedByName,
      createdAt: approvalLog.createdAt,
      deliverableTitle: deliverables.title,
    })
    .from(approvalLog)
    .innerJoin(deliverables, eq(approvalLog.deliverableId, deliverables.id))
    .where(eq(deliverables.clientId, clientId))
    .orderBy(desc(approvalLog.createdAt));
}

// ---------------------------------------------------------------------------
// Mutações (lado interno)
// ---------------------------------------------------------------------------

export async function createDeliverable(params: {
  clientId: string;
  taskId: string | null;
  title: string;
  description: string | null;
  createdBy: string;
  links: { url: string; title: string | null }[];
}) {
  const [deliverable] = await db
    .insert(deliverables)
    .values({
      clientId: params.clientId,
      taskId: params.taskId,
      title: params.title,
      description: params.description,
      createdBy: params.createdBy,
      status: "rascunho",
    })
    .returning();

  if (params.links.length > 0) {
    await db.insert(deliverableLinks).values(
      params.links.map((l) => ({
        deliverableId: deliverable.id,
        url: l.url,
        title: l.title,
      })),
    );
  }
  return deliverable;
}

/**
 * Envia o entregável para aprovação do cliente (§4.1): status → pendente e
 * move a tarefa de origem para "em aprovação". Não notifica ninguém — sem
 * e-mail, quem envia deve compartilhar manualmente o acesso ao portal com o
 * contato (aba Clientes → "Copiar link de acesso").
 */
export async function sendDeliverableForApproval(
  deliverableId: string,
  actorUserId: string,
) {
  const [d] = await db
    .select()
    .from(deliverables)
    .where(eq(deliverables.id, deliverableId))
    .limit(1);
  if (!d) return { ok: false as const, error: "Entregável não encontrado." };
  if (d.status !== "rascunho" && d.status !== "reprovado") {
    return { ok: false as const, error: "Entregável já está em aprovação ou decidido." };
  }

  await db
    .update(deliverables)
    .set({ status: "pendente", sentAt: new Date(), updatedAt: new Date() })
    .where(eq(deliverables.id, deliverableId));

  // Move a tarefa de origem para "em aprovação do cliente" (se aplicável).
  if (d.taskId) {
    const [task] = await db.select().from(tasks).where(eq(tasks.id, d.taskId)).limit(1);
    if (task && ["a_fazer", "em_execucao", "reprovada"].includes(task.status)) {
      await db
        .update(tasks)
        .set({ status: "em_aprovacao_cliente", updatedAt: new Date() })
        .where(eq(tasks.id, d.taskId));
      await db.insert(taskActivity).values({
        taskId: d.taskId,
        userId: actorUserId,
        action: "enviou_aprovacao",
        detail: d.title,
      });
    }
  }

  // Contatos ativos do cliente (para o lembrete de compartilhar acesso).
  const contacts = await db
    .select({ id: clientUsers.id })
    .from(clientUsers)
    .where(and(eq(clientUsers.clientId, d.clientId), eq(clientUsers.isActive, true)));

  return { ok: true as const, activeContacts: contacts.length };
}

/**
 * Registra a decisão do cliente (§4.1). Grava no LOG IMUTÁVEL, atualiza o
 * status do entregável e da tarefa de origem, e deixa rastro para o CS
 * (via atividade da tarefa). Reprovado → volta ao operador.
 */
export async function decideDeliverable(params: {
  deliverableId: string;
  clientUserId: string;
  clientUserName: string;
  decision: "aprovado" | "reprovado";
  comment: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  // Tudo numa transação, e a troca de status é condicional (só sai de
  // "pendente" uma vez): dois cliques ou duas abas não geram duas decisões
  // no log imutável — a segunda simplesmente não encontra mais o pendente.
  return db.transaction(async (tx) => {
    const [d] = await tx
      .update(deliverables)
      .set({ status: params.decision, decidedAt: new Date(), updatedAt: new Date() })
      .where(
        and(eq(deliverables.id, params.deliverableId), eq(deliverables.status, "pendente")),
      )
      .returning();
    if (!d) {
      return { ok: false, error: "Este entregável já foi decidido." };
    }

    // Log imutável (append-only; trigger no banco impede edição/remoção).
    await tx.insert(approvalLog).values({
      deliverableId: d.id,
      decision: params.decision,
      comment: params.comment,
      decidedByClientUserId: params.clientUserId,
      decidedByName: params.clientUserName,
    });

    // Status da tarefa de origem + rastro para o CS/operador.
    if (d.taskId) {
      const newTaskStatus = params.decision === "aprovado" ? "aprovada" : "reprovada";
      await tx
        .update(tasks)
        .set({ status: newTaskStatus, updatedAt: new Date() })
        .where(eq(tasks.id, d.taskId));
      await tx.insert(taskActivity).values({
        taskId: d.taskId,
        userId: null,
        action: params.decision === "aprovado" ? "cliente_aprovou" : "cliente_reprovou",
        detail: params.comment
          ? `${params.clientUserName}: ${params.comment}`
          : params.clientUserName,
      });
    }

    return { ok: true };
  });
}
