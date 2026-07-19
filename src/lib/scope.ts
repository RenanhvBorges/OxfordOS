import "server-only";
import { db } from "@/db";
import { clients, tasks } from "@/db/schema";
import { eq, or } from "drizzle-orm";
import { TASK_AREA, type TaskArea } from "@/db/schema";
import { headAreasFor, operatorAreasFor } from "./org";
import type { CurrentUser } from "./session";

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

export const ALL_AREAS = TASK_AREA;
