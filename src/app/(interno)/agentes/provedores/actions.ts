"use server";

import { revalidatePath } from "next/cache";
import { agentsUserOrError } from "@/lib/agents/access";
import {
  createProvider,
  deleteProvider,
  listModelsForProvider,
} from "@/lib/agents/provider-service";

export type ProviderActionResult = { ok: boolean; error?: string; message?: string };

export async function createProviderAction(input: {
  provider: string;
  label: string;
  apiKey: string;
}): Promise<ProviderActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await createProvider(auth.user.id, input);
  if (res.ok) revalidatePath("/agentes/provedores");
  return res;
}

export async function deleteProviderAction(id: string): Promise<ProviderActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await deleteProvider(auth.user.id, id);
  if (res.ok) revalidatePath("/agentes", "layout");
  return res;
}

export async function testProviderAction(id: string): Promise<ProviderActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await listModelsForProvider(auth.user.id, id);
  return res.ok
    ? { ok: true, message: `Chave funcionando (${res.models.length} modelos disponíveis).` }
    : res;
}
