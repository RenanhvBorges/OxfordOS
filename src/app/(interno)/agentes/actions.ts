"use server";

import { revalidatePath } from "next/cache";
import { agentsUserOrError } from "@/lib/agents/access";
import { listModelOptions, type ModelOptions } from "@/lib/agents/provider-service";
import {
  createAgent,
  deleteAgent,
  updateAgent,
  type AgentInput,
} from "@/lib/agents/agent-service";

export type AgentActionResult = { ok: boolean; error?: string; message?: string; id?: string };

export async function createAgentAction(input: AgentInput): Promise<AgentActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await createAgent(auth.user.id, input);
  if (res.ok) revalidatePath("/agentes");
  return res;
}

export async function updateAgentAction(id: string, input: AgentInput): Promise<AgentActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await updateAgent(auth.user.id, id, input);
  if (res.ok) revalidatePath("/agentes", "layout");
  return res.ok ? { ok: true, message: "Agente salvo." } : res;
}

export async function deleteAgentAction(id: string): Promise<AgentActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await deleteAgent(auth.user.id, id);
  if (res.ok) revalidatePath("/agentes");
  return res;
}

/** Modelos do dropdown para a chave escolhida (lista real da API do provedor). */
export async function listModelsAction(
  providerId: string,
): Promise<{ ok: true; options: ModelOptions } | { ok: false; error: string }> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  return { ok: true, options: await listModelOptions(auth.user.id, providerId) };
}
