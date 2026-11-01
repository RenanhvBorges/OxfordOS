"use server";

import { getCurrentUser } from "@/lib/session";
import { deleteMessage, sendMessage, type ChatMessageDTO } from "@/lib/chat-service";

export type SendResult =
  | { ok: true; message: ChatMessageDTO }
  | { ok: false; error: string };

export async function sendChatMessageAction(
  clientId: string,
  body: string,
): Promise<SendResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sessão expirada. Entre novamente." };
  return sendMessage(user, clientId, body);
}

export async function deleteChatMessageAction(
  messageId: string,
): Promise<{ ok: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sessão expirada. Entre novamente." };
  const res = await deleteMessage(user, messageId);
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}
