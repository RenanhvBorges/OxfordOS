import "server-only";
import { db } from "@/db";
import { clients, tasks } from "@/db/schema";
import { eq, or, inArray, type SQL } from "drizzle-orm";
import { TASK_AREA, type TaskArea } from "@/db/schema";
import { headAreasFor, operatorAreasFor } from "./org";
import { can, type CurrentUser } from "./session";

/**
 * Regras de visibilidade por cargo (§3.3 do PRD). O princípio guia:
 * acompanhar resultado ≠ microgerenciar processo. Cada usuário vê apenas o
 * escopo do seu papel; níveis gerenciais veem agregado (Fase 3), não o
 * detalhe de execução — que é do par PM ↔ operador.
 */

/** Vê todas as tarefas/clientes/áreas (CEO, COO, admin). */
export function seesEverything(user: CurrentUser): boolean {
  return user.isAdmin || user.permissions.has("tarefas.ver_todas");
}

// ---------------------------------------------------------------------------
// Áreas (eixo Área/Fila)
// ---------------------------------------------------------------------------

/** Áreas que o usuário pode ver no eixo de filas. "all" = todas. */
export function visibleAreasFor(user: CurrentUser): TaskArea[] | "all" {
  if (seesEverything(user)) return "all";
  const set = new Set<TaskArea>([
    ...operatorAreasFor(user.roleKeys),
    ...headAreasFor(user.roleKeys),
  ]);
  return [...set];
}

export function canAccessArea(user: CurrentUser, area: string): boolean {
  const areas = visibleAreasFor(user);
  if (areas === "all") return true;
  return areas.includes(area as TaskArea);
}

// ---------------------------------------------------------------------------
// Clientes (eixo Cliente/Projeto)
// ---------------------------------------------------------------------------

/**
 * Ids de clientes visíveis. "all" = todos.
 * - Admin/COO: todos.
 * - CS (clientes.ver sem ver_cliente): todos (leitura de relacionamento).
 * - PM (tarefas.ver_cliente): clientes onde é PM + clientes com tarefas suas.
 * - Demais: apenas clientes onde têm tarefas atribuídas.
 */
export async function visibleClientIdsFor(
  user: CurrentUser,
): Promise<string[] | "all"> {
  if (seesEverything(user)) return "all";

  const isPM = user.permissions.has("tarefas.ver_cliente");
  const isBroadReader =
    !isPM && user.permissions.has("clientes.ver"); // CS e afins
  if (isBroadReader) return "all";

  const ids = new Set<string>();

  if (isPM) {
    const owned = await db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.pmId, user.id));
    owned.forEach((c) => ids.add(c.id));
  }

  // Clientes onde o usuário tem tarefas (responsável ou criador).
  const viaTasks = await db
    .selectDistinct({ clientId: tasks.clientId })
    .from(tasks)
    .where(or(eq(tasks.assigneeId, user.id), eq(tasks.createdBy, user.id)));
  viaTasks.forEach((t) => {
    if (t.clientId) ids.add(t.clientId);
  });

  return [...ids];
}

export async function canAccessClient(
  user: CurrentUser,
  clientId: string,
): Promise<boolean> {
  const ids = await visibleClientIdsFor(user);
  if (ids === "all") return true;
  return ids.includes(clientId);
}

// ---------------------------------------------------------------------------
// Tarefas — quem vê, quem altera, quem reatribui
// ---------------------------------------------------------------------------

export interface TaskScopeFields {
  assigneeId: string | null;
  createdBy: string | null;
  clientId: string | null;
  area: string;
  parentTaskId: string | null;
}

/**
 * Pode ver o detalhe de uma tarefa? Segue a tabela §3.3 do PRD:
 *  - Admin/COO (ver_todas): tudo.
 *  - Responsável ou criador: sempre.
 *  - PM (ver_cliente): tarefas dos seus clientes.
 *  - Operador/Head: tarefas das suas filas (áreas).
 *  - Subtarefa: herda a visibilidade da tarefa-mãe.
 * CS e cargos de gestão sem esses vínculos não veem o detalhe de execução.
 */
export async function canViewTask(
  user: CurrentUser,
  task: TaskScopeFields,
): Promise<boolean> {
  if (!user.isActive) return false;
  if (seesEverything(user)) return true;
  if (task.assigneeId === user.id || task.createdBy === user.id) return true;

  if (task.clientId && user.permissions.has("tarefas.ver_cliente")) {
    const ids = await visibleClientIdsFor(user);
    if (ids === "all" || ids.includes(task.clientId)) return true;
  }

  const areas = visibleAreasFor(user);
  if (areas === "all" || areas.includes(task.area as TaskArea)) return true;

  if (task.parentTaskId) {
    const [parent] = await db
      .select()
      .from(tasks)
      .where(eq(tasks.id, task.parentTaskId))
      .limit(1);
    // Subtarefas têm um nível só (D1): a mãe não tem mãe.
    if (parent) return canViewTask(user, { ...parent, parentTaskId: null });
  }
  return false;
}

/** Pode editar dados/status? Responsável, criador ou editor com visibilidade. */
export async function canMutateTask(
  user: CurrentUser,
  task: TaskScopeFields,
): Promise<boolean> {
  if (user.isAdmin) return true;
  if (task.assigneeId === user.id || task.createdBy === user.id) return true;
  return can(user, "tarefas.editar") && (await canViewTask(user, task));
}

/**
 * Pode trocar o responsável de uma tarefa existente? Só superiores: quem tem
 * `tarefas.atribuir` (PM) e enxerga a tarefa, ou Admin. Um operador não
 * repassa a própria tarefa para outro operador.
 */
export async function canReassignTask(
  user: CurrentUser,
  task: TaskScopeFields,
): Promise<boolean> {
  if (user.isAdmin) return true;
  return can(user, "tarefas.atribuir") && (await canViewTask(user, task));
}

/**
 * Pode excluir? Quem criou, Admin, ou quem tem `tarefas.excluir` e enxerga a
 * tarefa. O responsável não apaga uma tarefa que recebeu de um superior.
 */
export async function canDeleteTask(
  user: CurrentUser,
  task: TaskScopeFields,
): Promise<boolean> {
  if (user.isAdmin || task.createdBy === user.id) return true;
  return can(user, "tarefas.excluir") && (await canViewTask(user, task));
}

/**
 * Condição SQL equivalente a canViewTask para listas (ex: Gantt), sem
 * subtarefas. `undefined` = sem restrição (vê tudo).
 */
export async function taskScopeCondition(user: CurrentUser): Promise<SQL | undefined> {
  if (seesEverything(user)) return undefined;
  const conds: SQL[] = [eq(tasks.assigneeId, user.id), eq(tasks.createdBy, user.id)];
  if (user.permissions.has("tarefas.ver_cliente")) {
    const ids = await visibleClientIdsFor(user);
    if (ids === "all") return undefined;
    if (ids.length > 0) conds.push(inArray(tasks.clientId, ids));
  }
  const areas = visibleAreasFor(user);
  if (areas === "all") return undefined;
  if (areas.length > 0) conds.push(inArray(tasks.area, areas));
  return or(...conds);
}

export const ALL_AREAS = TASK_AREA;
