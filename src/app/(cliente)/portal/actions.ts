"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentClient, clientLogout } from "@/lib/client-auth";
import { decideDeliverable } from "@/lib/deliverable-service";
import { db } from "@/db";
import { deliverables } from "@/db/schema";
import { eq } from "drizzle-orm";
import { fetchCustomRangeBlocks } from "@/lib/metrics-service";
import { redactForClient, type BlockLike } from "@/lib/ads/combine";
import { validateRange, type DateRange } from "@/lib/ads/types";
import { toLocalDay } from "@/lib/dates";

export type PortalResult = { ok: boolean; error?: string; message?: string };

/** Cliente aprova/reprova um entregável (grava no log imutável). */
export async function decideAction(
  deliverableId: string,
  decision: "aprovado" | "reprovado",
  comment: string,
): Promise<PortalResult> {
  const client = await getCurrentClient();
  if (!client) return { ok: false, error: "Sessão expirada. Entre novamente." };

  if (decision !== "aprovado" && decision !== "reprovado") {
    return { ok: false, error: "Decisão inválida." };
  }
  if (comment.length > 2000) {
    return { ok: false, error: "O comentário está longo demais (máx. 2.000 caracteres)." };
  }
  if (decision === "reprovado" && !comment.trim()) {
    return { ok: false, error: "Informe o motivo da reprovação." };
  }

  // Garante que o entregável é do cliente logado (isolamento).
  const [d] = await db
    .select()
    .from(deliverables)
    .where(eq(deliverables.id, deliverableId))
    .limit(1);
  if (!d || d.clientId !== client.clientId) {
    return { ok: false, error: "Entregável não encontrado." };
  }

  const res = await decideDeliverable({
    deliverableId,
    clientUserId: client.clientUserId,
    clientUserName: client.name,
    decision,
    comment: comment.trim() || null,
  });
  if (!res.ok) return { ok: false, error: res.error };

  revalidatePath("/portal");
  revalidatePath("/portal/historico");
  return { ok: true };
}

export async function portalLogoutAction() {
  await clientLogout();
  redirect("/portal/login");
}

/** Dados de um intervalo de datas personalizado, só do cliente logado (sem erros internos). */
export async function loadCustomPerformanceAction(
  range: DateRange,
): Promise<{ ok: boolean; error?: string; blocks?: BlockLike[] }> {
  const client = await getCurrentClient();
  if (!client) return { ok: false, error: "Sessão expirada. Entre novamente." };
  const invalid = validateRange(
    { since: String(range?.since ?? ""), until: String(range?.until ?? "") },
    toLocalDay(new Date()),
  );
  if (invalid) return { ok: false, error: invalid };
  const blocks = await fetchCustomRangeBlocks(client.clientId, {
    since: range.since,
    until: range.until,
  });
  return { ok: true, blocks: redactForClient(blocks) };
}
