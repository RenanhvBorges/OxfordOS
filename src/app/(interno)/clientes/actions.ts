"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { clients } from "@/db/schema";
import { requirePermission } from "@/lib/session";
import { eq } from "drizzle-orm";

export type ClientActionResult = {
  ok: boolean;
  error?: string;
  message?: string;
};

function parseClientForm(formData: FormData) {
  return {
    name: String(formData.get("name") || "").trim(),
    company: String(formData.get("company") || "").trim() || null,
    contactName: String(formData.get("contactName") || "").trim() || null,
    contactEmail: String(formData.get("contactEmail") || "").trim() || null,
    contactPhone: String(formData.get("contactPhone") || "").trim() || null,
    pmId: String(formData.get("pmId") || "").trim() || null,
  };
}

export async function createClientAction(
  formData: FormData,
): Promise<ClientActionResult> {
  await requirePermission("clientes.criar");
  const data = parseClientForm(formData);
  if (!data.name) {
    return { ok: false, error: "O nome do cliente é obrigatório." };
  }

  await db.insert(clients).values(data);
  revalidatePath("/clientes");
  return { ok: true, message: `Cliente "${data.name}" cadastrado.` };
}

export async function updateClientAction(
  clientId: string,
  formData: FormData,
): Promise<ClientActionResult> {
  await requirePermission("clientes.editar");
  const data = parseClientForm(formData);
  if (!data.name) {
    return { ok: false, error: "O nome do cliente é obrigatório." };
  }

  await db
    .update(clients)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(clients.id, clientId));
  revalidatePath("/clientes");
  return { ok: true, message: "Cliente atualizado." };
}

export async function setClientActiveAction(
  clientId: string,
  isActive: boolean,
): Promise<ClientActionResult> {
  await requirePermission("clientes.editar");
  await db
    .update(clients)
    .set({ isActive, updatedAt: new Date() })
    .where(eq(clients.id, clientId));
  revalidatePath("/clientes");
  return { ok: true };
}
