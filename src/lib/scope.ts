import "server-only";
import { withTenant } from "./db/tenant";
import { clients, clientMembers, tasks } from "@/db/schema";
import { and, eq, or, inArray, type SQL } from "drizzle-orm";
import { TASK_AREA, type TaskArea } from "@/db/schema";
import { listClients } from "./queries";
import { headAreasFor, operatorAreasFor, isHead } from "./org";
import { can, type CurrentUser } from "./session";

/**
 * Regras de visibilidade por cargo (§3.3 do PRD). O princípio guia:
 * acompanhar resultado ≠ microgerenciar processo. Cada usuário vê apenas o
 * escopo do seu papel; níveis gerenciais veem agregado (Fase 3), não o
 * detalhe de execução — que é do par PM ↔ operador.
 */

/** Cargos que só enxergam os clientes em que estão elencados. */
const CLIENT_SCOPED_ROLES = ["pm", "gestor_trafego"];

/** Vê todas as tarefas/clientes/áreas (CEO, COO, admin e Heads). */
export function seesEverything(user: CurrentUser): boolean {
  return (
    user.isAdmin ||
    user.permissions.has("tarefas.ver_todas") ||
    isHead(user.roleKeys)
  );
}

/**
 * PM e Gestor de Tráfego: acesso restrito aos clientes em que são o PM ou
 * constam na equipe do cliente (`client_members`). Quem enxerga tudo
 * (Head/CEO/COO) nunca é restrito.
 */
export function isClientScoped(user: CurrentUser): boolean {
  return (
    !seesEverything(user) &&
    user.roleKeys.some((k) => CLIENT_SCOPED_ROLES.includes(k))
  );
}

// ---------------------------------------------------------------------------
// Áreas (eixo Área/Fila)
// ---------------------------------------------------------------------------

/** Áreas que o usuário pode ver no eixo de filas. "all" = todas. */
export function visibleAreasFor(user: CurrentUser): TaskArea[] | "all" {
  if (seesEverything(user)) return "all";
  // PM/Gestor de Tráfego trabalham por cliente, não pela fila da área inteira.
  if (isClientScoped(user)) return [];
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
 * - Admin/CEO/COO/Heads: todos.
 * - PM e Gestor de Tráfego: só os clientes em que são o PM ou constam na
 *   equipe do cliente.
 * - CS (clientes.ver, sem restrição): todos (leitura de relacionamento).
 * - Demais: apenas clientes onde têm tarefas atribuídas.
 */
export async function visibleClientIdsFor(
  user: CurrentUser,
): Promise<string[] | "all"> {
  if (seesEverything(user)) return "all";

  const ids = new Set<string>();

  if (isClientScoped(user)) {
    const [owned, member] = await withTenant(user.organizationId, (tx) =>
      Promise.all([
        tx.select({ id: clients.id }).from(clients).where(eq(clients.pmId, user.id)),
        tx
          .select({ id: clientMembers.clientId })
          .from(clientMembers)
          .where(eq(clientMembers.userId, user.id)),
      ]),
    );
    owned.forEach((c) => ids.add(c.id));
    member.forEach((c) => ids.add(c.id));
    return [...ids];
  }

  if (user.permissions.has("clientes.ver")) return "all";

  // Clientes onde o usuário tem tarefas (responsável ou criador).
  const viaTasks = await withTenant(user.organizationId, (tx) =>
    tx
      .selectDistinct({ clientId: tasks.clientId })
      .from(tasks)
      .where(or(eq(tasks.assigneeId, user.id), eq(tasks.createdBy, user.id))),
  );
  viaTasks.forEach((t) => {
    if (t.clientId) ids.add(t.clientId);
  });

  return [...ids];
}

/** Clientes (com PM) que o usuário pode enxergar — para listas e seletores. */
export async function listVisibleClients(user: CurrentUser) {
  const [all, ids] = await Promise.all([listClients(user.organizationId), visibleClientIdsFor(user)]);
  return ids === "all" ? all : all.filter((c) => ids.includes(c.id));
}

export async function canAccessClient(
  user: CurrentUser,
  clientId: string,
): Promise<boolean> {
  const ids = await visibleClientIdsFor(user);
  if (ids === "all") {
    // "Vê todos" = todos DA SUA organização: confere que o cliente é dela.
    const [row] = await withTenant(user.organizationId, (tx) =>
      tx
        .select({ id: clients.id })
        .from(clients)
        .where(and(eq(clients.id, clientId), eq(clients.organizationId, user.organizationId)))
        .limit(1),
    );
    return Boolean(row);
  }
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

  if (
    task.clientId &&
    (isClientScoped(user) || user.permissions.has("tarefas.ver_cliente"))
  ) {
    const ids = await visibleClientIdsFor(user);
    if (ids === "all" || ids.includes(task.clientId)) return true;
  }

  const areas = visibleAreasFor(user);
  if (areas === "all" || areas.includes(task.area as TaskArea)) return true;

  const parentId = task.parentTaskId;
  if (parentId) {
    const [parent] = await withTenant(user.organizationId, (tx) =>
      tx.select().from(tasks).where(eq(tasks.id, parentId)).limit(1),
    );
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
  if (isClientScoped(user) || user.permissions.has("tarefas.ver_cliente")) {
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
