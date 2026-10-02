import "server-only";
import { db } from "@/db";
import {
  tasks,
  taskLinks,
  taskActivity,
  clients,
  users,
  type TaskStatus,
} from "@/db/schema";
import { and, eq, desc, asc, inArray, isNull, sql } from "drizzle-orm";
import { allowedTransitions } from "./tasks";
import { alias } from "drizzle-orm/pg-core";

// ---------------------------------------------------------------------------
// Leituras
// ---------------------------------------------------------------------------

const assigneeAlias = alias(users, "assignee");

const taskListColumns = {
  id: tasks.id,
  title: tasks.title,
  status: tasks.status,
  area: tasks.area,
  dueDate: tasks.dueDate,
  clientId: tasks.clientId,
  clientName: clients.name,
  assigneeId: tasks.assigneeId,
  assigneeName: assigneeAlias.name,
  requiresClientApproval: tasks.requiresClientApproval,
  recurrence: tasks.recurrence,
  parentTaskId: tasks.parentTaskId,
  createdAt: tasks.createdAt,
};

function baseTaskQuery() {
  return db
    .select(taskListColumns)
    .from(tasks)
    .leftJoin(clients, eq(tasks.clientId, clients.id))
    .leftJoin(assigneeAlias, eq(tasks.assigneeId, assigneeAlias.id));
}

export type TaskListItem = Awaited<ReturnType<typeof listMyTasks>>[number];

/** Tarefas do usuário (dashboard universal). Só tarefas de topo (sem subtarefas). */
export async function listMyTasks(userId: string) {
  return baseTaskQuery()
    .where(and(eq(tasks.assigneeId, userId), isNull(tasks.parentTaskId)))
    .orderBy(asc(tasks.dueDate), desc(tasks.createdAt));
}

/** Tarefas de um cliente/projeto (visão PM, cruzando áreas). */
export async function listTasksByClient(clientId: string) {
  return baseTaskQuery()
    .where(and(eq(tasks.clientId, clientId), isNull(tasks.parentTaskId)))
    .orderBy(asc(tasks.dueDate), desc(tasks.createdAt));
}

/** Fila de uma área (visão do operador/Head). */
export async function listTasksByArea(area: string) {
  return baseTaskQuery()
    .where(and(eq(tasks.area, area), isNull(tasks.parentTaskId)))
    .orderBy(asc(tasks.dueDate), desc(tasks.createdAt));
}

/** Contagem de tarefas abertas por área, para o índice de filas. */
export async function areaOpenCounts() {
  const rows = await db
    .select({ area: tasks.area, count: sql<number>`count(*)::int` })
    .from(tasks)
    .where(and(isNull(tasks.parentTaskId), inArray(tasks.status, [
      "a_fazer",
      "em_execucao",
      "em_aprovacao_cliente",
      "reprovada",
      "bloqueada",
    ])))
    .groupBy(tasks.area);
  return new Map(rows.map((r) => [r.area, r.count]));
}

/** Detalhe completo de uma tarefa: dados, links, subtarefas e atividade. */
export async function getTaskDetail(taskId: string) {
  const [task] = await baseTaskQuery().where(eq(tasks.id, taskId)).limit(1);
  if (!task) return null;

  const [full] = await db
    .select()
    .from(tasks)
    .where(eq(tasks.id, taskId))
    .limit(1);

  const [links, subtasks, activity] = await Promise.all([
    db
      .select()
      .from(taskLinks)
      .where(eq(taskLinks.taskId, taskId))
      .orderBy(desc(taskLinks.createdAt)),
    baseTaskQuery()
      .where(eq(tasks.parentTaskId, taskId))
      .orderBy(asc(tasks.createdAt)),
    db
      .select({
        id: taskActivity.id,
        action: taskActivity.action,
        detail: taskActivity.detail,
        createdAt: taskActivity.createdAt,
        userName: users.name,
      })
      .from(taskActivity)
      .leftJoin(users, eq(taskActivity.userId, users.id))
      .where(eq(taskActivity.taskId, taskId))
      .orderBy(desc(taskActivity.createdAt)),
  ]);

  return { task, full, links, subtasks, activity };
}

// ---------------------------------------------------------------------------
// Mutações
// ---------------------------------------------------------------------------

export async function logTaskActivity(
  taskId: string,
  userId: string | null,
  action: string,
  detail?: string,
) {
  await db.insert(taskActivity).values({ taskId, userId, action, detail });
}

export interface TaskInput {
  title: string;
  description?: string | null;
  objective?: string | null;
  assigneeId?: string | null;
  clientId?: string | null;
  area: string;
  platform?: string | null;
  dueDate?: Date | null;
  recurrence: string;
  briefing?: string | null;
  budget?: string | null;
  requiresClientApproval: boolean;
  parentTaskId?: string | null;
}

export async function createTask(input: TaskInput, createdBy: string) {
  const [task] = await db
    .insert(tasks)
    .values({ ...input, createdBy })
    .returning();
  await logTaskActivity(task.id, createdBy, "criou", "Tarefa criada");
  return task;
}

export async function updateTask(
  taskId: string,
  input: Partial<Omit<TaskInput, "parentTaskId">>,
  userId: string,
) {
  await db
    .update(tasks)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(tasks.id, taskId));
  await logTaskActivity(taskId, userId, "editou", "Dados da tarefa atualizados");
}

/**
 * Muda o status validando a transição na máquina de estados (D2).
 * Retorna erro legível se a transição for inválida.
 */
export async function changeTaskStatus(
  taskId: string,
  next: TaskStatus,
  userId: string,
): Promise<{ ok: boolean; error?: string }> {
  const [task] = await db
    .select()
    .from(tasks)
    .where(eq(tasks.id, taskId))
    .limit(1);
  if (!task) return { ok: false, error: "Tarefa não encontrada." };

  const current = task.status as TaskStatus;
  if (current === next) return { ok: true };

  const allowed = allowedTransitions(current, task.requiresClientApproval);
  if (!allowed.includes(next)) {
    return { ok: false, error: "Transição de status inválida." };
  }

  await db
    .update(tasks)
    .set({
      status: next,
      completedAt: next === "concluida" ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(tasks.id, taskId));

  await logTaskActivity(taskId, userId, "mudou_status", `→ ${next}`);
  return { ok: true };
}

export async function addTaskLink(
  taskId: string,
  url: string,
  title: string | null,
  userId: string,
) {
  await db.insert(taskLinks).values({ taskId, url, title, createdBy: userId });
  await logTaskActivity(taskId, userId, "adicionou_link", title ?? url);
}

export async function removeTaskLink(linkId: string, userId: string) {
  const [link] = await db
    .select()
    .from(taskLinks)
    .where(eq(taskLinks.id, linkId))
    .limit(1);
  if (!link) return;
  await db.delete(taskLinks).where(eq(taskLinks.id, linkId));
  await logTaskActivity(link.taskId, userId, "removeu_link", link.title ?? link.url);
}

export async function deleteTask(taskId: string) {
  // Subtarefas e links caem por cascade / referência; remove filhas explicitamente.
  await db.delete(tasks).where(eq(tasks.parentTaskId, taskId));
  await db.delete(tasks).where(eq(tasks.id, taskId));
}
