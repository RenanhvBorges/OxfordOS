"use server";

import { revalidatePath } from "next/cache";
import { tenantDb } from "@/lib/tenant-context";
import { tasks } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/session";
import { canMutateTask } from "@/lib/scope";
import { createSos } from "@/lib/head-service";

export type SosActionResult = { ok: boolean; error?: string };

/**
 * Operador aciona um SOS dentro da tarefa. Roteia ao Head da área da tarefa.
 * Permitido a quem pode mexer na tarefa (responsável, criador, editor, admin).
 */
export async function raiseSosAction(
  taskId: string,
  theme: string,
  description: string,
): Promise<SosActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!theme.trim()) return { ok: false, error: "Informe o tema do travamento." };

  const [task] = await tenantDb((tx, orgId) =>
    tx.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.organizationId, orgId))).limit(1),
  );
  if (!task) return { ok: false, error: "Tarefa não encontrada." };

  if (!(await canMutateTask(user, task))) return { ok: false, error: "Sem permissão nesta tarefa." };

  const sos = await createSos({
    taskId,
    area: task.area,
    theme: theme.trim(),
    description: description.trim() || null,
    requesterId: user.id,
  });
  if (!sos) return { ok: false, error: "Tarefa não encontrada." };

  revalidatePath("/tarefas/" + taskId);
  revalidatePath("/head");
  return { ok: true };
}
