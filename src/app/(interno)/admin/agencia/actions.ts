"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/session";
import { setAgencyName } from "@/lib/agency";

export async function updateAgencyAction(
  formData: FormData,
): Promise<{ ok: boolean; error?: string; message?: string }> {
  await requireAdmin();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { ok: false, error: "Informe o nome da agência." };
  if (name.length > 120) return { ok: false, error: "Nome longo demais." };
  await setAgencyName(name);
  revalidatePath("/", "layout");
  return { ok: true, message: "Dados da agência atualizados." };
}
