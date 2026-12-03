"use server";

import { after } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { deleteMessage, sendMessage, type ChatMessageDTO } from "@/lib/chat-service";
import { startAgentCall } from "@/lib/agents/team-chat-service";

export type SendResult =
  | { ok: true; message: ChatMessageDTO }
  | { ok: false; error: string };

/** Com `agentId`, a mensagem chama esse agente: ele responde em segundo plano (aparece "digitando…"). */
export async function sendChatMessageAction(
  clientId: string,
  body: string,
  agentId?: string,
): Promise<SendResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sessão expirada. Entre novamente." };
  if (typeof body !== "string") return { ok: false, error: "Mensagem inválida." };
  if (!agentId) return sendMessage(user, clientId, body);

  const res = await startAgentCall(user, clientId, body, agentId);
  if (!res.ok) return res;
  // Roda depois da resposta à pessoa; o chat consulta novidades a cada poucos segundos.
  after(res.execute);
  return { ok: true, message: res.message };
}

export async function deleteChatMessageAction(
  messageId: string,
): Promise<{ ok: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sessão expirada. Entre novamente." };
  const res = await deleteMessage(user, messageId);
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}
