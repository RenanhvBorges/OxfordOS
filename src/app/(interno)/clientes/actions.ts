"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { clients, clientUsers } from "@/db/schema";
import { requirePermission } from "@/lib/session";
import { sendClientMagicLink } from "@/lib/client-auth";
import { eq, and } from "drizzle-orm";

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

// --- Contatos do portal do cliente (Modo Cliente) ---

export async function addClientContactAction(
  clientId: string,
  formData: FormData,
): Promise<ClientActionResult> {
  await requirePermission("clientes.editar");
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!name || !email) {
    return { ok: false, error: "Nome e e-mail são obrigatórios." };
  }

  const existing = await db
    .select({ id: clientUsers.id })
    .from(clientUsers)
    .where(and(eq(clientUsers.clientId, clientId), eq(clientUsers.email, email)))
    .limit(1);
  if (existing.length > 0) {
    return { ok: false, error: "Já existe um contato com este e-mail." };
  }

  await db.insert(clientUsers).values({ clientId, name, email });
  revalidatePath(`/clientes/${clientId}`);
  return { ok: true, message: "Contato adicionado." };
}

export async function sendPortalAccessAction(
  clientUserId: string,
  clientId: string,
): Promise<ClientActionResult> {
  await requirePermission("clientes.editar");
  const res = await sendClientMagicLink(clientUserId);
  if (!res.ok) return { ok: false, error: res.error };
  revalidatePath(`/clientes/${clientId}`);
  return { ok: true, message: "Link de acesso enviado ao contato." };
}
