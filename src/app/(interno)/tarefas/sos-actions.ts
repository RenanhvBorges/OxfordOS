"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { eq } from "drizzle-orm";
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
  if (theme.length > 200 || description.length > 10_000) {
    return { ok: false, error: "Texto longo demais." };
  }

  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!task) return { ok: false, error: "Tarefa não encontrada." };

  if (!(await canMutateTask(user, task))) return { ok: false, error: "Sem permissão nesta tarefa." };

  await createSos({
    taskId,
    area: task.area,
    theme: theme.trim(),
    description: description.trim() || null,
    requesterId: user.id,
  });

  revalidatePath("/tarefas/" + taskId);
  revalidatePath("/head");
  return { ok: true };
}
