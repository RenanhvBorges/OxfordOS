"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/session";
import { headAreasFor } from "@/lib/org";
import { resolveSos, createAudit, getSos } from "@/lib/head-service";
import { tenantDb } from "@/lib/tenant-context";
import { tasks } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import type { QualityRating } from "@/db/schema";

export type HeadActionResult = { ok: boolean; error?: string };

/** Verifica se o usuário é Head (ou admin) de uma área específica. */
async function assertHeadOfArea(area: string) {
  const user = await getCurrentUser();
  if (!user) return { user: null, ok: false as const };
  const areas = headAreasFor(user.roleKeys);
  const ok = user.isAdmin || areas.includes(area as never);
  return { user, ok };
}

export async function resolveSosAction(
  sosId: string,
  resolution: string,
): Promise<HeadActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!resolution.trim())
    return { ok: false, error: "Descreva como foi resolvido." };

  const sos = await getSos(sosId);
  if (!sos) return { ok: false, error: "SOS não encontrado." };

  const { ok } = await assertHeadOfArea(sos.area);
  if (!ok) return { ok: false, error: "Você não é Head desta área." };

  await resolveSos(sosId, user.id, resolution.trim());
  revalidatePath("/head");
  revalidatePath("/tarefas/" + sos.taskId);
  return { ok: true };
}

export async function createAuditAction(
  taskId: string,
  rating: QualityRating,
  notes: string,
): Promise<HeadActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };

  const [task] = await tenantDb((tx, orgId) =>
    tx
      .select({ area: tasks.area })
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.organizationId, orgId)))
      .limit(1),
  );
  if (!task) return { ok: false, error: "Tarefa não encontrada." };

  const { ok } = await assertHeadOfArea(task.area);
  if (!ok) return { ok: false, error: "Você não é Head desta área." };

  const saved = await createAudit({ taskId, auditorId: user.id, rating, notes: notes.trim() || null });
  if (!saved) return { ok: false, error: "Tarefa não encontrada." };
  revalidatePath("/head");
  revalidatePath("/tarefas/" + taskId);
  return { ok: true };
}
