"use server";

import { revalidatePath } from "next/cache";
import { agentsUserOrError } from "@/lib/agents/access";
import { clearTestMessages, runTestMessage } from "@/lib/agents/run-service";

export type TestActionResult = { ok: boolean; error?: string };

export async function sendTestMessageAction(agentId: string, message: string): Promise<TestActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await runTestMessage(auth.user.id, agentId, message);
  revalidatePath(`/agentes/${agentId}`);
  return res;
}

export async function clearTestAction(agentId: string): Promise<TestActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const ok = await clearTestMessages(auth.user.id, agentId);
  revalidatePath(`/agentes/${agentId}`);
  return ok ? { ok: true } : { ok: false, error: "Agente não encontrado." };
}
