import "server-only";
import { db } from "@/db";
import {
  tasks,
  taskLinks,
  taskActivity,
  clients,
  aiAgents,
  users,
  type TaskStatus,
} from "@/db/schema";
import {
  and,
  eq,
  ne,
  desc,
  asc,
  inArray,
  notInArray,
  isNull,
  isNotNull,
  lt,
  lte,
  ilike,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { NONE, type TaskFilters } from "./task-filters";
import { allowedTransitions, STATUS_META } from "./tasks";
import { onTaskStatusChanged, pendingPrerequisites } from "./onboarding-service";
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
  startDate: tasks.startDate,
  dueDate: tasks.dueDate,
  clientId: tasks.clientId,
  clientName: clients.name,
  assigneeId: tasks.assigneeId,
  assigneeAgentId: tasks.assigneeAgentId,
  // Pessoa ou, se o responsável é um agente de IA, o nome dele marcado como agente.
  assigneeName: sql<string | null>`coalesce(${assigneeAlias.name}, ${aiAgents.name} || ' (agente)')`,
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
    .leftJoin(assigneeAlias, eq(tasks.assigneeId, assigneeAlias.id))
    .leftJoin(aiAgents, eq(tasks.assigneeAgentId, aiAgents.id));
}

export type TaskListItem = Awaited<ReturnType<typeof listMyTasks>>[number];

/** Fim do dia de hoje no horário de Brasília (UTC-3, sem horário de verão). */
function endOfTodayBRT(): Date {
  const brt = new Date(Date.now() - 3 * 60 * 60 * 1000);
  const y = brt.getUTCFullYear();
  const m = brt.getUTCMonth();
  const d = brt.getUTCDate();
  return new Date(Date.UTC(y, m, d, 23 + 3, 59, 59, 999));
}

/** Traduz os filtros da URL em condições SQL. */
function filterConditions(f: TaskFilters | undefined): SQL[] {
  if (!f) return [];
  const conds: SQL[] = [];
  const now = new Date();

  if (f.status) {
    conds.push(eq(tasks.status, f.status));
  } else if (f.situacao === "abertas") {
    conds.push(ne(tasks.status, "concluida"));
  } else if (f.situacao === "concluidas") {
    conds.push(eq(tasks.status, "concluida"));
  } else if (f.situacao === "atrasadas") {
    conds.push(
      notInArray(tasks.status, ["concluida", "aguardando_cliente"]),
      isNotNull(tasks.dueDate),
      lt(tasks.dueDate, now),
    );
  }

  if (f.responsavel === NONE) conds.push(isNull(tasks.assigneeId));
  else if (f.responsavel) conds.push(eq(tasks.assigneeId, f.responsavel));

  if (f.cliente === NONE) conds.push(isNull(tasks.clientId));
  else if (f.cliente) conds.push(eq(tasks.clientId, f.cliente));

  if (f.area) conds.push(eq(tasks.area, f.area));

  if (f.prazo === "sem_prazo") conds.push(isNull(tasks.dueDate));
  else if (f.prazo === "hoje") conds.push(lte(tasks.dueDate, endOfTodayBRT()));
  else if (f.prazo === "semana") {
    conds.push(lte(tasks.dueDate, new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)));
  }

  if (f.q) {
    const term = `%${f.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    conds.push(or(ilike(tasks.title, term), ilike(tasks.description, term))!);
  }
  return conds;
}

function listTasks(base: SQL, filters?: TaskFilters) {
  return baseTaskQuery()
    .where(and(base, isNull(tasks.parentTaskId), ...filterConditions(filters)))
    .orderBy(sql`${tasks.dueDate} asc nulls last`, desc(tasks.createdAt));
}

/** Tarefas dentro do escopo de visibilidade do usuário (`undefined` = tudo). */
export async function listScopedTasks(scope: SQL | undefined, filters?: TaskFilters) {
  return listTasks(scope ?? sql`true`, filters);
}

/** Tarefas do usuário (dashboard universal). Só tarefas de topo (sem subtarefas). */
export async function listMyTasks(userId: string, filters?: TaskFilters) {
  return listTasks(eq(tasks.assigneeId, userId), filters);
}

/** Tarefas de um cliente/projeto (visão PM, cruzando áreas). */
export async function listTasksByClient(clientId: string, filters?: TaskFilters) {
  return listTasks(eq(tasks.clientId, clientId), filters);
}

/** Fila de uma área (visão do operador/Head). */
export async function listTasksByArea(
  area: string,
  filters?: TaskFilters,
  scope?: SQL,
) {
  return listTasks(and(eq(tasks.area, area), scope)!, filters);
}

/**
 * Tarefas para o Gantt: de topo, visíveis (`scope`), filtradas, que tenham
 * alguma data e cruzem a janela [from, to).
 */
export async function listTasksForGantt(
  scope: SQL | undefined,
  filters: TaskFilters,
  from: Date,
  to: Date,
) {
  const start = sql`coalesce(${tasks.startDate}, least(${tasks.createdAt}, ${tasks.dueDate}), ${tasks.dueDate})`;
  const end = sql`coalesce(${tasks.dueDate}, ${tasks.startDate})`;
  return db
    .select({
      ...taskListColumns,
      startDate: tasks.startDate,
      completedAt: tasks.completedAt,
    })
    .from(tasks)
    .leftJoin(clients, eq(tasks.clientId, clients.id))
    .leftJoin(assigneeAlias, eq(tasks.assigneeId, assigneeAlias.id))
    .leftJoin(aiAgents, eq(tasks.assigneeAgentId, aiAgents.id))
    .where(
      and(
        isNull(tasks.parentTaskId),
        scope,
        or(isNotNull(tasks.startDate), isNotNull(tasks.dueDate)),
        // SQL bruto não converte Date: passa ISO (UTC, como as colunas guardam).
        sql`${start} < ${to.toISOString()}::timestamp`,
        sql`${end} >= ${from.toISOString()}::timestamp`,
        ...filterConditions(filters),
      ),
    )
    .orderBy(sql`${start} asc`, asc(tasks.title))
    .limit(500);
}

/** Contagem de tarefas abertas por área, para o índice de filas. */
export async function areaOpenCounts(scope?: SQL) {
  const rows = await db
    .select({ area: tasks.area, count: sql<number>`count(*)::int` })
    .from(tasks)
    .where(and(scope, isNull(tasks.parentTaskId), inArray(tasks.status, [
      "a_fazer",
      "em_execucao",
      "em_aprovacao_cliente",
      "reprovada",
      "bloqueada",
      "aguardando_cliente",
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
  /** Agente de IA responsável (exclusivo com assigneeId). */
  assigneeAgentId?: string | null;
  clientId?: string | null;
  area: string;
  platform?: string | null;
  startDate?: Date | null;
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
  input: Partial<Omit<TaskInput, "parentTaskId">> & { agentStartedAt?: Date | null },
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
  opts: { skipPrerequisites?: boolean } = {},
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

  // Etapa de onboarding: só começa depois das etapas de que depende.
  if (current === "a_fazer" && next !== "bloqueada" && !opts.skipPrerequisites) {
    const pending = await pendingPrerequisites(taskId);
    if (pending.length > 0) {
      return {
        ok: false,
        error: `Esta etapa depende de: ${pending.join("; ")}. Conclua essas etapas antes.`,
      };
    }
  }

  // "Aguardando cliente" pausa o prazo: ao sair, o prazo anda o tempo parado.
  const now = new Date();
  let dueDate = task.dueDate;
  let pausedMs = 0;
  if (current === "aguardando_cliente" && task.waitingSince && task.dueDate) {
    pausedMs = Math.max(0, now.getTime() - task.waitingSince.getTime());
    dueDate = new Date(task.dueDate.getTime() + pausedMs);
  }

  await db
    .update(tasks)
    .set({
      status: next,
      completedAt: next === "concluida" ? now : null,
      waitingSince: next === "aguardando_cliente" ? now : null,
      dueDate,
      updatedAt: now,
    })
    .where(eq(tasks.id, taskId));

  await logTaskActivity(taskId, userId, "mudou_status", `→ ${STATUS_META[next].label}`);
  if (pausedMs >= 60_000) {
    await logTaskActivity(
      taskId,
      userId,
      "editou",
      `Prazo estendido em ${formatPause(pausedMs)} (tempo aguardando o cliente)`,
    );
  }
  await onTaskStatusChanged(taskId, next);
  return { ok: true };
}

function formatPause(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h${min % 60 ? ` ${min % 60}min` : ""}`;
  const d = Math.floor(h / 24);
  return `${d} dia${d > 1 ? "s" : ""}${h % 24 ? ` ${h % 24}h` : ""}`;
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

/** Remove um link, desde que pertença à tarefa informada. */
export async function removeTaskLink(linkId: string, taskId: string, userId: string) {
  const [link] = await db
    .delete(taskLinks)
    .where(and(eq(taskLinks.id, linkId), eq(taskLinks.taskId, taskId)))
    .returning();
  if (!link) return;
  await logTaskActivity(link.taskId, userId, "removeu_link", link.title ?? link.url);
}

export async function deleteTask(taskId: string) {
  // Subtarefas e links caem por cascade / referência; remove filhas explicitamente.
  await db.transaction(async (tx) => {
    await tx.delete(tasks).where(eq(tasks.parentTaskId, taskId));
    await tx.delete(tasks).where(eq(tasks.id, taskId));
  });
}
