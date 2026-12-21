"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/session";
import { headAreasFor } from "@/lib/org";
import { resolveSos, createAudit } from "@/lib/head-service";
import { db } from "@/db";
import { sosRequests, tasks } from "@/db/schema";
import { eq } from "drizzle-orm";
import { QUALITY_RATING, type QualityRating } from "@/db/schema";
import { LIMITS } from "@/lib/validation";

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
  if (resolution.length > LIMITS.long) return { ok: false, error: "Texto longo demais." };

  const [sos] = await db
    .select()
    .from(sosRequests)
    .where(eq(sosRequests.id, sosId))
    .limit(1);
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
  if (!(QUALITY_RATING as readonly string[]).includes(rating)) {
    return { ok: false, error: "Avaliação inválida." };
  }
  if (notes.length > LIMITS.long) return { ok: false, error: "Observações longas demais." };

  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!task) return { ok: false, error: "Tarefa não encontrada." };

  const { ok } = await assertHeadOfArea(task.area);
  if (!ok) return { ok: false, error: "Você não é Head desta área." };

  await createAudit({ taskId, auditorId: user.id, rating, notes: notes.trim() || null });
  revalidatePath("/head");
  revalidatePath("/tarefas/" + taskId);
  return { ok: true };
}
