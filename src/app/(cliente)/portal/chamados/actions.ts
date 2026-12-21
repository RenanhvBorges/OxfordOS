"use server";

import { revalidatePath } from "next/cache";
import { getCurrentClient } from "@/lib/client-auth";
import { addClientMessage, createTicket } from "@/lib/ticket-service";

export type TicketActionResult = { ok: boolean; error?: string; id?: string };

/** O cliente abre um chamado para a Oxford. */
export async function openTicketAction(formData: FormData): Promise<TicketActionResult> {
  const client = await getCurrentClient();
  if (!client) return { ok: false, error: "Sessão expirada. Entre novamente." };

  const res = await createTicket({
    organizationId: client.organizationId,
    clientId: client.clientId,
    clientUserId: client.clientUserId,
    clientUserName: client.name,
    subject: String(formData.get("subject") ?? ""),
    category: String(formData.get("category") ?? "outro"),
    body: String(formData.get("body") ?? ""),
  });
  if (!res.ok) return { ok: false, error: res.error };
  revalidatePath("/portal/chamados");
  return { ok: true, id: res.id };
}

/** O cliente escreve de novo em um chamado dele. */
export async function replyTicketAction(
  ticketId: string,
  formData: FormData,
): Promise<TicketActionResult> {
  const client = await getCurrentClient();
  if (!client) return { ok: false, error: "Sessão expirada. Entre novamente." };

  const res = await addClientMessage({
    organizationId: client.organizationId,
    ticketId,
    clientId: client.clientId,
    clientUserId: client.clientUserId,
    clientUserName: client.name,
    body: String(formData.get("body") ?? ""),
  });
  if (!res.ok) return { ok: false, error: res.error };
  revalidatePath(`/portal/chamados/${ticketId}`);
  revalidatePath("/portal/chamados");
  return { ok: true };
}
