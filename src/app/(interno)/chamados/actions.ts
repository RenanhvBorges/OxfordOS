"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/session";
import { addTeamReply } from "@/lib/ticket-service";

export type ReplyResult = { ok: boolean; error?: string };

/** O PM responde (e, se quiser, encerra) um chamado do portal. */
export async function replyToTicketAction(
  ticketId: string,
  formData: FormData,
): Promise<ReplyResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };

  const res = await addTeamReply({
    ticketId,
    user,
    body: String(formData.get("body") ?? ""),
    close: formData.get("close") === "1",
  });
  if (!res.ok) return { ok: false, error: res.error };
  revalidatePath(`/chamados/${ticketId}`);
  revalidatePath("/chamados");
  revalidatePath("/");
  return { ok: true };
}
