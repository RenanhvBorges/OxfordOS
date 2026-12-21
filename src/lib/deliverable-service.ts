import "server-only";
import { withTenant } from "@/lib/db/tenant";
import { tenantDb } from "@/lib/tenant-context";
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

const SENDABLE: DeliverableStatus[] = ["rascunho", "reprovado"];

// Serviço de entregáveis e aprovações (Modo Cliente — seção 4 do PRD).
//
// Multi-tenant (Fase 2): funções do portal recebem a organização do cliente
// logado (`CurrentClient.organizationId`) e filtram por ela explicitamente;
// funções do Modo Interno usam a organização do colaborador (`tenantDb`).
// Inserts gravam `organizationId` explícito: o DEFAULT da coluna ainda é a
// Oxford durante a transição.

// ---------------------------------------------------------------------------
// Leituras
// ---------------------------------------------------------------------------

export async function listDeliverablesForTask(taskId: string) {
  return tenantDb((tx) =>
    tx
      .select()
      .from(deliverables)
      .where(eq(deliverables.taskId, taskId))
      .orderBy(desc(deliverables.createdAt)),
  );
}

export async function getDeliverableWithLinks(id: string) {
  return tenantDb(async (tx) => {
    const [deliverable] = await tx
      .select()
      .from(deliverables)
      .where(eq(deliverables.id, id))
      .limit(1);
    if (!deliverable) return null;
    const links = await tx
      .select()
      .from(deliverableLinks)
      .where(eq(deliverableLinks.deliverableId, id));
    return { deliverable, links };
  });
}

/** Entregáveis de um cliente (para o portal), por status. */
export async function listDeliverablesForClient(
  organizationId: string,
  clientId: string,
  statuses?: DeliverableStatus[],
) {
  const ofClient = and(
    eq(deliverables.organizationId, organizationId),
    eq(deliverables.clientId, clientId),
  );
  const where = statuses ? and(ofClient, inArray(deliverables.status, statuses)) : ofClient;
  return withTenant(organizationId, async (tx) => {
    const rows = await tx
      .select()
      .from(deliverables)
      .where(where)
      .orderBy(desc(deliverables.createdAt));

    // Links de todos (poucos itens no MVP).
    const ids = rows.map((r) => r.id);
    const links =
      ids.length > 0
        ? await tx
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
  });
}

/** Log imutável de decisões de um cliente (histórico do portal). */
export async function listDecisionLogForClient(organizationId: string, clientId: string) {
  return withTenant(organizationId, (tx) =>
    tx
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
      .where(
        and(
          eq(deliverables.organizationId, organizationId),
          eq(deliverables.clientId, clientId),
        ),
      )
      .orderBy(desc(approvalLog.createdAt)),
  );
}

/**
 * Entregável do cliente logado (portal), ou null se não for dele. Isolamento:
 * filtra por organização E cliente, nunca só pelo id vindo do navegador.
 */
export async function getClientDeliverable(
  organizationId: string,
  clientId: string,
  deliverableId: string,
) {
  const [d] = await withTenant(organizationId, (tx) =>
    tx
      .select({ id: deliverables.id })
      .from(deliverables)
      .where(
        and(
          eq(deliverables.id, deliverableId),
          eq(deliverables.organizationId, organizationId),
          eq(deliverables.clientId, clientId),
        ),
      )
      .limit(1),
  );
  return d ?? null;
}

// ---------------------------------------------------------------------------
// Mutações (lado interno)
// ---------------------------------------------------------------------------

export async function createDeliverable(params: {
  /** Organização da tarefa de origem (o entregável nasce nela). */
  organizationId: string;
  clientId: string;
  taskId: string | null;
  title: string;
  description: string | null;
  createdBy: string;
  links: { url: string; title: string | null }[];
}) {
  // Entregável e links juntos: sem entregável "órfão" de links se algo falhar.
  return withTenant(params.organizationId, async (tx) => {
    const [deliverable] = await tx
      .insert(deliverables)
      .values({
        organizationId: params.organizationId,
        clientId: params.clientId,
        taskId: params.taskId,
        title: params.title,
        description: params.description,
        createdBy: params.createdBy,
        status: "rascunho",
      })
      .returning();

    if (params.links.length > 0) {
      await tx.insert(deliverableLinks).values(
        params.links.map((l) => ({
          organizationId: params.organizationId,
          deliverableId: deliverable.id,
          url: l.url,
          title: l.title,
        })),
      );
    }
    return deliverable;
  });
}

/**
 * Envia o entregável para aprovação do cliente (§4.1): status → pendente e
 * move a tarefa de origem para "em aprovação". Não notifica ninguém — sem
 * e-mail, quem envia deve compartilhar manualmente o acesso ao portal com o
 * contato (aba Clientes → "Copiar link de acesso").
 */
export async function sendDeliverableForApproval(
  deliverableId: string,
  actor: { id: string; organizationId: string },
) {
  return withTenant(actor.organizationId, async (tx) => {
    const [d] = await tx
      .select()
      .from(deliverables)
      .where(
        and(
          eq(deliverables.id, deliverableId),
          eq(deliverables.organizationId, actor.organizationId),
        ),
      )
      .limit(1);
    if (!d) return { ok: false as const, error: "Entregável não encontrado." };
    const alreadySent = {
      ok: false as const,
      error: "Entregável já está em aprovação ou decidido.",
    };
    if (!SENDABLE.includes(d.status as DeliverableStatus)) return alreadySent;

    // Condicional ao status: dois cliques simultâneos não enviam duas vezes.
    const [sent] = await tx
      .update(deliverables)
      .set({ status: "pendente", sentAt: new Date(), updatedAt: new Date() })
      .where(and(eq(deliverables.id, deliverableId), inArray(deliverables.status, SENDABLE)))
      .returning({ id: deliverables.id });
    if (!sent) return alreadySent;

    // Move a tarefa de origem para "em aprovação do cliente" (se aplicável).
    if (d.taskId) {
      const [task] = await tx.select().from(tasks).where(eq(tasks.id, d.taskId)).limit(1);
      if (task && ["a_fazer", "em_execucao", "reprovada"].includes(task.status)) {
        await tx
          .update(tasks)
          .set({ status: "em_aprovacao_cliente", updatedAt: new Date() })
          .where(eq(tasks.id, d.taskId));
        await tx.insert(taskActivity).values({
          organizationId: d.organizationId,
          taskId: d.taskId,
          userId: actor.id,
          action: "enviou_aprovacao",
          detail: d.title,
        });
      }
    }

    // Contatos ativos do cliente (para o lembrete de compartilhar acesso).
    const contacts = await tx
      .select({ id: clientUsers.id })
      .from(clientUsers)
      .where(and(eq(clientUsers.clientId, d.clientId), eq(clientUsers.isActive, true)));

    return { ok: true as const, activeContacts: contacts.length };
  });
}

/**
 * Registra a decisão do cliente (§4.1). Grava no LOG IMUTÁVEL, atualiza o
 * status do entregável e da tarefa de origem, e deixa rastro para o CS
 * (via atividade da tarefa). Reprovado → volta ao operador.
 */
export async function decideDeliverable(params: {
  /** Organização e cliente do contato logado no portal (isolamento). */
  organizationId: string;
  clientId: string;
  deliverableId: string;
  clientUserId: string;
  clientUserName: string;
  decision: "aprovado" | "reprovado";
  comment: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  // Tudo numa transação, e a troca de status é condicional (só sai de
  // "pendente" uma vez): dois cliques ou duas abas não geram duas decisões
  // no log imutável — a segunda simplesmente não encontra mais o pendente.
  return withTenant(params.organizationId, async (tx) => {
    const [d] = await tx
      .update(deliverables)
      .set({ status: params.decision, decidedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(deliverables.id, params.deliverableId),
          eq(deliverables.organizationId, params.organizationId),
          eq(deliverables.clientId, params.clientId),
          eq(deliverables.status, "pendente"),
        ),
      )
      .returning();
    if (!d) {
      return { ok: false, error: "Este entregável já foi decidido." };
    }

    // Log imutável (append-only; trigger no banco impede edição/remoção).
    await tx.insert(approvalLog).values({
      organizationId: d.organizationId,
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
        organizationId: d.organizationId,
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
