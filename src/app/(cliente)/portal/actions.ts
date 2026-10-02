"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentClient, clientLogout } from "@/lib/client-auth";
import { decideDeliverable } from "@/lib/deliverable-service";
import { db } from "@/db";
import { deliverables } from "@/db/schema";
import { eq } from "drizzle-orm";

export type PortalResult = { ok: boolean; error?: string; message?: string };

/** Cliente aprova/reprova um entregável (grava no log imutável). */
export async function decideAction(
  deliverableId: string,
  decision: "aprovado" | "reprovado",
  comment: string,
): Promise<PortalResult> {
  const client = await getCurrentClient();
  if (!client) return { ok: false, error: "Sessão expirada. Entre novamente." };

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
