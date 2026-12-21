"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser, can } from "@/lib/session";
import {
  createCustomMetric,
  deleteCustomMetric,
  updateCustomMetric,
  validateCustomMetric,
  type CustomMetricInput,
} from "@/lib/custom-metrics";

export type CustomMetricResult = { ok: boolean; error?: string; message?: string; id?: string };

/** Quem define KPIs (PM) ou admin cria e edita métricas personalizadas. */
async function requireKpiEditor() {
  const user = await getCurrentUser();
  if (!user) return null;
  return user.isAdmin || can(user, "clientes.definir_kpis") ? user : null;
}

const UUID_RE = /^[0-9a-f-]{36}$/;

export async function saveCustomMetricAction(
  id: string | null,
  input: CustomMetricInput,
): Promise<CustomMetricResult> {
  const user = await requireKpiEditor();
  if (!user) return { ok: false, error: "Sem permissão para criar métricas." };
  if (id && !UUID_RE.test(id)) return { ok: false, error: "Métrica inválida." };
  const error = validateCustomMetric(input);
  if (error) return { ok: false, error };
  let savedId = id;
  if (id) await updateCustomMetric(user.organizationId, id, input);
  else savedId = await createCustomMetric(user.organizationId, input, user.id);
  revalidatePath("/clientes", "layout");
  revalidatePath("/portal/desempenho");
  return { ok: true, id: savedId ?? undefined, message: id ? "Métrica atualizada." : "Métrica criada." };
}

export async function deleteCustomMetricAction(id: string): Promise<CustomMetricResult> {
  const user = await requireKpiEditor();
  if (!user) return { ok: false, error: "Sem permissão para excluir métricas." };
  if (!UUID_RE.test(id)) return { ok: false, error: "Métrica inválida." };
  await deleteCustomMetric(user.organizationId, id);
  revalidatePath("/clientes", "layout");
  revalidatePath("/portal/desempenho");
  return { ok: true, message: "Métrica excluída." };
}
