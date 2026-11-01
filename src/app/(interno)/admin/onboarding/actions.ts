"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/session";
import {
  createTemplateStep,
  deleteTemplateStep,
  moveTemplateStep,
  setTemplateStepActive,
  updateTemplateStep,
  validateTemplateStep,
  type TemplateStepInput,
} from "@/lib/onboarding-service";

export type TemplateActionResult = { ok: boolean; error?: string; message?: string };

function parse(formData: FormData): TemplateStepInput {
  const s = (k: string) => {
    const v = String(formData.get(k) ?? "").trim();
    return v === "" ? null : v;
  };
  const visible = formData.get("clientVisible") === "on";
  return {
    title: String(formData.get("title") ?? "").trim(),
    instructions: s("instructions"),
    phase: String(formData.get("phase") ?? ""),
    responsibleRole: String(formData.get("responsibleRole") ?? ""),
    area: String(formData.get("area") ?? "geral"),
    offsetDays: Number(formData.get("offsetDays") ?? 0),
    dependsOn: formData.getAll("dependsOn").map(String),
    clientVisible: visible,
    requiresClientAction: visible && formData.get("requiresClientAction") === "on",
    clientInstructions: visible ? s("clientInstructions") : null,
  };
}

function done(message: string): TemplateActionResult {
  revalidatePath("/admin/onboarding");
  return { ok: true, message };
}

export async function saveTemplateStepAction(
  stepId: string | null,
  formData: FormData,
): Promise<TemplateActionResult> {
  await requireAdmin();
  const input = parse(formData);
  const error = await validateTemplateStep(input, stepId);
  if (error) return { ok: false, error };
  if (stepId) await updateTemplateStep(stepId, input);
  else await createTemplateStep(input);
  return done(stepId ? "Etapa atualizada." : "Etapa adicionada ao modelo.");
}

export async function moveTemplateStepAction(
  stepId: string,
  direction: "up" | "down",
): Promise<TemplateActionResult> {
  await requireAdmin();
  await moveTemplateStep(stepId, direction);
  return done("Ordem atualizada.");
}

export async function setTemplateStepActiveAction(
  stepId: string,
  isActive: boolean,
): Promise<TemplateActionResult> {
  await requireAdmin();
  await setTemplateStepActive(stepId, isActive);
  return done(isActive ? "Etapa reativada." : "Etapa desativada.");
}

export async function deleteTemplateStepAction(stepId: string): Promise<TemplateActionResult> {
  await requireAdmin();
  await deleteTemplateStep(stepId);
  return done("Etapa excluída do modelo.");
}
