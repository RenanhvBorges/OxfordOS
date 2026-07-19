import "server-only";
import { db } from "@/db";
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

// Serviço do Head: SOS, auditoria por amostragem e indicadores de treinamento
// (seção 5.4 do PRD).

// ---------------------------------------------------------------------------
// SOS
// ---------------------------------------------------------------------------

export async function createSos(params: {
  taskId: string;
  area: string;
  theme: string;
  description: string | null;
  requesterId: string;
}) {
  const [sos] = await db.insert(sosRequests).values(params).returning();
  await db.insert(taskActivity).values({
    taskId: params.taskId,
    userId: params.requesterId,
    action: "acionou_sos",
    detail: params.theme,
  });
  return sos;
}

export async function listSosForTask(taskId: string) {
  const requester = alias(users, "sos_requester");
  const resolver = alias(users, "sos_resolver");
  return db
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
    .where(eq(sosRequests.taskId, taskId))
    .orderBy(desc(sosRequests.createdAt));
}

export async function resolveSos(
  sosId: string,
  resolvedBy: string,
  resolution: string,
) {
  const [sos] = await db
    .select()
    .from(sosRequests)
    .where(eq(sosRequests.id, sosId))
    .limit(1);
  if (!sos || sos.status === "resolvido") return;

  await db
    .update(sosRequests)
    .set({ status: "resolvido", resolvedBy, resolution, resolvedAt: new Date() })
    .where(eq(sosRequests.id, sosId));

  await db.insert(taskActivity).values({
    taskId: sos.taskId,
    userId: resolvedBy,
    action: "resolveu_sos",
    detail: sos.theme,
  });
}

/** SOS abertos nas áreas do Head, com contexto de tarefa/cliente. */
export async function listOpenSosForAreas(areas: string[]) {
  if (areas.length === 0) return [];
  const requester = alias(users, "sos_requester");
  return db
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
      and(eq(sosRequests.status, "aberto"), inArray(sosRequests.area, areas)),
    )
    .orderBy(desc(sosRequests.createdAt));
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

  // Ids já auditados (evita reaparecer).
  const audited = await db
    .select({ taskId: qualityAudits.taskId })
    .from(qualityAudits);
  const auditedIds = audited.map((a) => a.taskId);

  const conditions = [
    inArray(tasks.area, areas),
    inArray(tasks.status, ["concluida", "aprovada"]),
  ];
  if (auditedIds.length > 0) {
    conditions.push(notInArray(tasks.id, auditedIds));
  }

  return db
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
}

export async function createAudit(params: {
  taskId: string;
  auditorId: string;
  rating: QualityRating;
  notes: string | null;
}) {
  await db.insert(qualityAudits).values(params);
  await db.insert(taskActivity).values({
    taskId: params.taskId,
    userId: params.auditorId,
    action: "auditou",
    detail: `Qualidade: ${params.rating}`,
  });
}

export async function listRecentAudits(areas: string[], limit = 20) {
  if (areas.length === 0) return [];
  const auditor = alias(users, "audit_auditor");
  return db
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
    .where(inArray(tasks.area, areas))
    .orderBy(desc(qualityAudits.createdAt))
    .limit(limit);
}

// ---------------------------------------------------------------------------
// Indicadores de treinamento (SOS por tema e por operador)
// ---------------------------------------------------------------------------

export async function sosThemeStats(areas: string[]) {
  if (areas.length === 0) return [];
  return db
    .select({
      theme: sosRequests.theme,
      count: sql<number>`count(*)::int`,
    })
    .from(sosRequests)
    .where(inArray(sosRequests.area, areas))
    .groupBy(sosRequests.theme)
    .orderBy(sql`count(*) desc`);
}

export async function sosOperatorStats(areas: string[]) {
  if (areas.length === 0) return [];
  return db
    .select({
      operator: users.name,
      count: sql<number>`count(*)::int`,
    })
    .from(sosRequests)
    .leftJoin(users, eq(sosRequests.requesterId, users.id))
    .where(inArray(sosRequests.area, areas))
    .groupBy(users.name)
    .orderBy(sql`count(*) desc`);
}
