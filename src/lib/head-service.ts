import "server-only";
import {
  sosRequests,
  qualityAudits,
  tasks,
  taskActivity,
  users,
  clients,
  type QualityRating,
} from "@/db/schema";
import { and, eq, inArray, desc, sql, notInArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { tenantDb } from "./tenant-context";

// Serviço do Head: SOS, auditoria por amostragem e indicadores de treinamento
// (seção 5.4 do PRD).
//
// Multi-tenant: tudo roda na organização do usuário logado (`tenantDb`), com
// filtro explícito de organização em cada consulta e organização explícita
// em cada insert. `users` é global: só entra por join a partir de linhas da
// organização (nome de quem pediu/resolveu).

// ---------------------------------------------------------------------------
// SOS
// ---------------------------------------------------------------------------

/** Abre um SOS. Devolve null se a tarefa não for da organização. */
export async function createSos(params: {
  taskId: string;
  area: string;
  theme: string;
  description: string | null;
  requesterId: string;
}) {
  return tenantDb(async (tx, orgId) => {
    const [task] = await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.id, params.taskId), eq(tasks.organizationId, orgId)))
      .limit(1);
    if (!task) return null;
    const [sos] = await tx
      .insert(sosRequests)
      .values({ ...params, organizationId: orgId })
      .returning();
    await tx.insert(taskActivity).values({
      organizationId: orgId,
      taskId: params.taskId,
      userId: params.requesterId,
      action: "acionou_sos",
      detail: params.theme,
    });
    return sos;
  });
}

export async function listSosForTask(taskId: string) {
  const requester = alias(users, "sos_requester");
  const resolver = alias(users, "sos_resolver");
  return tenantDb((tx, orgId) =>
    tx
      .select({
        id: sosRequests.id,
        area: sosRequests.area,
        theme: sosRequests.theme,
        description: sosRequests.description,
        status: sosRequests.status,
        resolution: sosRequests.resolution,
        createdAt: sosRequests.createdAt,
        resolvedAt: sosRequests.resolvedAt,
        requesterName: requester.name,
        resolverName: resolver.name,
      })
      .from(sosRequests)
      .leftJoin(requester, eq(sosRequests.requesterId, requester.id))
      .leftJoin(resolver, eq(sosRequests.resolvedBy, resolver.id))
      .where(and(eq(sosRequests.taskId, taskId), eq(sosRequests.organizationId, orgId)))
      .orderBy(desc(sosRequests.createdAt)),
  );
}

/** SOS da organização (para checar a área antes de resolver). */
export async function getSos(sosId: string) {
  const [sos] = await tenantDb((tx, orgId) =>
    tx
      .select()
      .from(sosRequests)
      .where(and(eq(sosRequests.id, sosId), eq(sosRequests.organizationId, orgId)))
      .limit(1),
  );
  return sos ?? null;
}

export async function resolveSos(
  sosId: string,
  resolvedBy: string,
  resolution: string,
) {
  await tenantDb(async (tx, orgId) => {
    // UPDATE condicional: só resolve uma vez, mesmo com dois cliques simultâneos.
    const [sos] = await tx
      .update(sosRequests)
      .set({ status: "resolvido", resolvedBy, resolution, resolvedAt: new Date() })
      .where(
        and(
          eq(sosRequests.id, sosId),
          eq(sosRequests.organizationId, orgId),
          eq(sosRequests.status, "aberto"),
        ),
      )
      .returning({ taskId: sosRequests.taskId, theme: sosRequests.theme });
    if (!sos) return;

    await tx.insert(taskActivity).values({
      organizationId: orgId,
      taskId: sos.taskId,
      userId: resolvedBy,
      action: "resolveu_sos",
      detail: sos.theme,
    });
  });
}

/** SOS abertos nas áreas do Head, com contexto de tarefa/cliente. */
export async function listOpenSosForAreas(areas: string[]) {
  if (areas.length === 0) return [];
  const requester = alias(users, "sos_requester");
  return tenantDb((tx, orgId) =>
    tx
      .select({
        id: sosRequests.id,
        taskId: sosRequests.taskId,
        taskTitle: tasks.title,
        clientName: clients.name,
        area: sosRequests.area,
        theme: sosRequests.theme,
        description: sosRequests.description,
        createdAt: sosRequests.createdAt,
        requesterName: requester.name,
      })
      .from(sosRequests)
      .innerJoin(tasks, eq(sosRequests.taskId, tasks.id))
      .leftJoin(clients, eq(tasks.clientId, clients.id))
      .leftJoin(requester, eq(sosRequests.requesterId, requester.id))
      .where(
        and(
          eq(sosRequests.organizationId, orgId),
          eq(sosRequests.status, "aberto"),
          inArray(sosRequests.area, areas),
        ),
      )
      .orderBy(desc(sosRequests.createdAt)),
  );
}

// ---------------------------------------------------------------------------
// Auditoria por amostragem
// ---------------------------------------------------------------------------

/**
 * Amostra de entregas para auditar: tarefas concluídas/aprovadas nas áreas do
 * Head que ainda não foram auditadas. O Head escolhe o que revisar (não tudo).
 */
export async function listAuditSample(areas: string[], limit = 20) {
  if (areas.length === 0) return [];
  const assignee = alias(users, "audit_assignee");

  return tenantDb(async (tx, orgId) => {
    // Ids já auditados (evita reaparecer).
    const audited = await tx
      .select({ taskId: qualityAudits.taskId })
      .from(qualityAudits)
      .where(eq(qualityAudits.organizationId, orgId));
    const auditedIds = audited.map((a) => a.taskId);

    const conditions = [
      eq(tasks.organizationId, orgId),
      inArray(tasks.area, areas),
      inArray(tasks.status, ["concluida", "aprovada"]),
    ];
    if (auditedIds.length > 0) {
      conditions.push(notInArray(tasks.id, auditedIds));
    }

    return tx
      .select({
        id: tasks.id,
        title: tasks.title,
        area: tasks.area,
        status: tasks.status,
        clientName: clients.name,
        assigneeName: assignee.name,
        completedAt: tasks.completedAt,
      })
      .from(tasks)
      .leftJoin(clients, eq(tasks.clientId, clients.id))
      .leftJoin(assignee, eq(tasks.assigneeId, assignee.id))
      .where(and(...conditions))
      .orderBy(desc(tasks.completedAt))
      .limit(limit);
  });
}

/** Registra uma auditoria. Devolve false se a tarefa não for da organização. */
export async function createAudit(params: {
  taskId: string;
  auditorId: string;
  rating: QualityRating;
  notes: string | null;
}): Promise<boolean> {
  return tenantDb(async (tx, orgId) => {
    const [task] = await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.id, params.taskId), eq(tasks.organizationId, orgId)))
      .limit(1);
    if (!task) return false;
    await tx.insert(qualityAudits).values({ ...params, organizationId: orgId });
    await tx.insert(taskActivity).values({
      organizationId: orgId,
      taskId: params.taskId,
      userId: params.auditorId,
      action: "auditou",
      detail: `Qualidade: ${params.rating}`,
    });
    return true;
  });
}

export async function listRecentAudits(areas: string[], limit = 20) {
  if (areas.length === 0) return [];
  const auditor = alias(users, "audit_auditor");
  return tenantDb((tx, orgId) =>
    tx
      .select({
        id: qualityAudits.id,
        taskId: qualityAudits.taskId,
        taskTitle: tasks.title,
        rating: qualityAudits.rating,
        notes: qualityAudits.notes,
        createdAt: qualityAudits.createdAt,
        auditorName: auditor.name,
      })
      .from(qualityAudits)
      .innerJoin(tasks, eq(qualityAudits.taskId, tasks.id))
      .leftJoin(auditor, eq(qualityAudits.auditorId, auditor.id))
      .where(and(eq(qualityAudits.organizationId, orgId), inArray(tasks.area, areas)))
      .orderBy(desc(qualityAudits.createdAt))
      .limit(limit),
  );
}

// ---------------------------------------------------------------------------
// Indicadores de treinamento (SOS por tema e por operador)
// ---------------------------------------------------------------------------

export async function sosThemeStats(areas: string[]) {
  if (areas.length === 0) return [];
  return tenantDb((tx, orgId) =>
    tx
      .select({
        theme: sosRequests.theme,
        count: sql<number>`count(*)::int`,
      })
      .from(sosRequests)
      .where(and(eq(sosRequests.organizationId, orgId), inArray(sosRequests.area, areas)))
      .groupBy(sosRequests.theme)
      .orderBy(sql`count(*) desc`),
  );
}

export async function sosOperatorStats(areas: string[]) {
  if (areas.length === 0) return [];
  return tenantDb((tx, orgId) =>
    tx
      .select({
        operator: users.name,
        count: sql<number>`count(*)::int`,
      })
      .from(sosRequests)
      .leftJoin(users, eq(sosRequests.requesterId, users.id))
      .where(and(eq(sosRequests.organizationId, orgId), inArray(sosRequests.area, areas)))
      .groupBy(users.name)
      .orderBy(sql`count(*) desc`),
  );
}
