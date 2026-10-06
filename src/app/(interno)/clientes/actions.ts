"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { clients, clientUsers, clientMembers } from "@/db/schema";
import { requirePermission } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import { generateClientMagicLink } from "@/lib/client-auth";
import { eq, and } from "drizzle-orm";

export type ClientActionResult = {
  ok: boolean;
  error?: string;
  message?: string;
  url?: string;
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

/** Permissão + escopo: PM/Gestor de Tráfego só mexem nos clientes elencados. */
async function requireClientAccess(clientId: string, permission: string) {
  const user = await requirePermission(permission);
  if (!(await canAccessClient(user, clientId))) {
    throw new Error("Você não tem acesso a este cliente.");
  }
  return user;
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
  await requireClientAccess(clientId, "clientes.editar");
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
  await requireClientAccess(clientId, "clientes.editar");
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
  await requireClientAccess(clientId, "clientes.editar");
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

/**
 * Gera um link de acesso ao portal para o contato. Não envia nada — a UI
 * copia o link para o colaborador compartilhar manualmente (WhatsApp etc).
 */
export async function generatePortalAccessLinkAction(
  clientUserId: string,
  clientId: string,
): Promise<ClientActionResult> {
  await requireClientAccess(clientId, "clientes.editar");
  const [contact] = await db
    .select({ id: clientUsers.id })
    .from(clientUsers)
    .where(and(eq(clientUsers.id, clientUserId), eq(clientUsers.clientId, clientId)))
    .limit(1);
  if (!contact) return { ok: false, error: "Contato não encontrado neste cliente." };
  const res = await generateClientMagicLink(clientUserId);
  if (!res.ok) return { ok: false, error: res.error };
  revalidatePath(`/clientes/${clientId}`);
  return {
    ok: true,
    url: res.url,
    message: `Link gerado (válido por ${res.expiresInMin} min). Copiado — compartilhe com o contato.`,
  };
}

// --- Equipe de tráfego do cliente ---

/** Define os Gestores de Tráfego elencados no cliente (substitui a lista). */
export async function setClientTeamAction(
  clientId: string,
  userIds: string[],
): Promise<ClientActionResult> {
  const user = await requireClientAccess(clientId, "clientes.editar");
  const unique = [...new Set(userIds)];
  await db.transaction(async (tx) => {
    await tx.delete(clientMembers).where(eq(clientMembers.clientId, clientId));
    if (unique.length > 0) {
      await tx
        .insert(clientMembers)
        .values(unique.map((userId) => ({ clientId, userId, addedBy: user.id })));
    }
  });
  revalidatePath(`/clientes/${clientId}`);
  revalidatePath("/");
  return { ok: true, message: "Equipe do cliente atualizada." };
}
