"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/session";
import { parseLocalInput } from "@/lib/dates";
import {
  canStartOnboarding,
  deleteOnboarding,
  startOnboarding,
} from "@/lib/onboarding-service";

export type OnboardingActionResult = { ok: boolean; error?: string; message?: string };

function refresh(clientId: string) {
  revalidatePath(`/clientes/${clientId}/onboarding`);
  revalidatePath(`/clientes/${clientId}`);
  revalidatePath("/onboarding");
  revalidatePath("/");
}

export async function startOnboardingAction(
  clientId: string,
  d0: string,
): Promise<OnboardingActionResult> {
  const user = await requireUser();
  if (!(await canStartOnboarding(user, clientId))) {
    return { ok: false, error: "Sem permissão para iniciar o onboarding deste cliente." };
  }
  // D0 às 9h de Brasília (início do expediente).
  const start = parseLocalInput(/^\d{4}-\d{2}-\d{2}$/.test(d0) ? `${d0}T09:00` : null);
  if (!start) return { ok: false, error: "Informe a data de início (D0)." };

  const res = await startOnboarding(clientId, start, user.id);
  if (!res.ok) return res;
  refresh(clientId);
  return { ok: true, message: `Onboarding iniciado: ${res.created} tarefas geradas.` };
}

export async function deleteOnboardingAction(clientId: string): Promise<OnboardingActionResult> {
  const user = await requireUser();
  if (!user.isAdmin) return { ok: false, error: "Só administradores excluem um onboarding." };
  await deleteOnboarding(clientId);
  refresh(clientId);
  return { ok: true, message: "Onboarding e tarefas geradas excluídos." };
}
