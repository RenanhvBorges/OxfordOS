"use server";

import { revalidatePath } from "next/cache";
import { agentsUserOrError } from "@/lib/agents/access";
import { clearConversation, sendConversationMessage } from "@/lib/agents/conversation-service";

export type PrivateChatResult = { ok: boolean; error?: string };

export async function sendPrivateChatAction(agentId: string, message: string): Promise<PrivateChatResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await sendConversationMessage("chat", auth.user.id, agentId, message);
  revalidatePath("/agentes/chat");
  return res;
}

export async function clearPrivateChatAction(agentId: string): Promise<PrivateChatResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const ok = await clearConversation("chat", auth.user.id, agentId);
  revalidatePath("/agentes/chat");
  return ok ? { ok: true } : { ok: false, error: "Agente não encontrado." };
}
