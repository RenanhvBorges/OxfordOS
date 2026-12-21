"use server";

import { revalidatePath } from "next/cache";
import { tenantDb } from "@/lib/tenant-context";
import { withTenant } from "@/lib/db/tenant";
import {
  clients,
  clientUsers,
  clientMembers,
  clientMagicLinks,
  clientSessions,
  approvalLog,
} from "@/db/schema";
import { requirePermission, getCurrentUser, can } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import {
  clientDeletionSummary,
  deleteClientCascade,
  type ClientDeletionSummary,
} from "@/lib/client-service";
import { sanitizeKpiKeys, sanitizeCharts, MAX_KPIS, MAX_CHARTS } from "@/lib/ads/kpis";
import { generateClientAccessLink } from "@/lib/client-auth";
import { eq, and, isNull, count } from "drizzle-orm";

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
  const user = await requirePermission("clientes.criar");
  const data = parseClientForm(formData);
  if (!data.name) {
    return { ok: false, error: "O nome do cliente é obrigatório." };
  }

  // Org explícita: o portal confia em clients.organization_id (o DEFAULT da
  // coluna ainda é a Oxford durante a transição).
  await withTenant(user.organizationId, (tx) =>
    tx.insert(clients).values({ ...data, organizationId: user.organizationId }),
  );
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

  await tenantDb((tx) => tx
    .update(clients)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(clients.id, clientId)));
  revalidatePath("/clientes");
  return { ok: true, message: "Cliente atualizado." };
}

export async function setClientActiveAction(
  clientId: string,
  isActive: boolean,
): Promise<ClientActionResult> {
  await requireClientAccess(clientId, "clientes.editar");
  await tenantDb((tx) => tx
    .update(clients)
    .set({ isActive, updatedAt: new Date() })
    .where(eq(clients.id, clientId)));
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

  const existing = await tenantDb((tx) => tx
    .select({ id: clientUsers.id })
    .from(clientUsers)
    .where(and(eq(clientUsers.clientId, clientId), eq(clientUsers.email, email)))
    .limit(1));
  if (existing.length > 0) {
    return { ok: false, error: "Já existe um contato com este e-mail." };
  }

  // O contato nasce na organização do cliente (o portal usa essa org).
  const created = await tenantDb(async (tx) => {
    const [client] = await tx
      .select({ organizationId: clients.organizationId })
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);
    if (!client) return false;
    await tx
      .insert(clientUsers)
      .values({ organizationId: client.organizationId, clientId, name, email });
    return true;
  });
  if (!created) return { ok: false, error: "Cliente não encontrado." };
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
  const [contact] = await tenantDb((tx) => tx
    .select({ id: clientUsers.id })
    .from(clientUsers)
    .where(and(eq(clientUsers.id, clientUserId), eq(clientUsers.clientId, clientId)))
    .limit(1));
  if (!contact) return { ok: false, error: "Contato não encontrado neste cliente." };
  const res = await generateClientAccessLink(clientUserId);
  if (!res.ok) return { ok: false, error: res.error };
  revalidatePath(`/clientes/${clientId}`);
  return {
    ok: true,
    url: res.url,
    message:
      "Link de acesso permanente copiado (não expira). Compartilhe só com o contato — para invalidar, use Revogar acesso.",
  };
}

/** Contato do portal que pertence ao cliente (evita mexer em contato de outro cliente). */
async function getOwnContact(contactId: string, clientId: string) {
  const [contact] = await tenantDb((tx) => tx
    .select()
    .from(clientUsers)
    .where(and(eq(clientUsers.id, contactId), eq(clientUsers.clientId, clientId)))
    .limit(1));
  return contact ?? null;
}

/**
 * Revoga o acesso ao portal: invalida o link permanente (o próximo link
 * gerado será outro), apaga links temporários antigos e encerra as sessões
 * abertas do contato.
 */
export async function revokeClientContactAccessAction(
  contactId: string,
  clientId: string,
): Promise<ClientActionResult> {
  await requireClientAccess(clientId, "clientes.editar");
  if (!(await getOwnContact(contactId, clientId))) {
    return { ok: false, error: "Contato não encontrado neste cliente." };
  }
  // Tudo ou nada: não deixa um link ou sessão vivos se uma etapa falhar.
  await tenantDb(async (tx) => {
    await tx
      .delete(clientMagicLinks)
      .where(and(eq(clientMagicLinks.clientUserId, contactId), isNull(clientMagicLinks.usedAt)));
    await tx
      .update(clientUsers)
      .set({ accessTokenHash: null, accessTokenCipher: null })
      .where(eq(clientUsers.id, contactId));
    await tx.delete(clientSessions).where(eq(clientSessions.clientUserId, contactId));
  });
  revalidatePath(`/clientes/${clientId}`);
  return {
    ok: true,
    message: "Acesso revogado: o link anterior parou de funcionar e as sessões foram encerradas. Gere um novo link quando quiser.",
  };
}

export async function setClientContactActiveAction(
  contactId: string,
  clientId: string,
  isActive: boolean,
): Promise<ClientActionResult> {
  await requireClientAccess(clientId, "clientes.editar");
  if (!(await getOwnContact(contactId, clientId))) {
    return { ok: false, error: "Contato não encontrado neste cliente." };
  }
  await tenantDb(async (tx) => {
    await tx.update(clientUsers).set({ isActive }).where(eq(clientUsers.id, contactId));
    if (!isActive) {
      await tx.delete(clientSessions).where(eq(clientSessions.clientUserId, contactId));
    }
  });
  revalidatePath(`/clientes/${clientId}`);
  return { ok: true, message: isActive ? "Contato reativado." : "Contato desativado." };
}

/**
 * Exclui o contato do portal (e seus links e sessões). Quem já registrou
 * decisões de aprovação não pode ser excluído: o log é imutável (auditoria),
 * então esses contatos só podem ser desativados.
 */
export async function deleteClientContactAction(
  contactId: string,
  clientId: string,
): Promise<ClientActionResult> {
  await requireClientAccess(clientId, "clientes.editar");
  const contact = await getOwnContact(contactId, clientId);
  if (!contact) return { ok: false, error: "Contato não encontrado neste cliente." };

  const [decisions] = await tenantDb((tx) => tx
    .select({ n: count() })
    .from(approvalLog)
    .where(eq(approvalLog.decidedByClientUserId, contactId)));
  if (decisions.n > 0) {
    return {
      ok: false,
      error:
        "Este contato tem decisões de aprovação registradas. Esse histórico é imutável (auditoria), então ele não pode ser excluído — use Desativar.",
    };
  }

  try {
    await tenantDb((tx) => tx.delete(clientUsers).where(eq(clientUsers.id, contactId)));
  } catch {
    return {
      ok: false,
      error: "Não foi possível excluir o contato (pode ter surgido uma aprovação agora). Use Desativar.",
    };
  }
  revalidatePath(`/clientes/${clientId}`);
  return { ok: true, message: `Contato "${contact.name}" excluído.` };
}

// --- Dashboard interno do cliente: KPIs e gráficos (definidos pelo PM) ---

/**
 * Salva os KPIs/gráficos do dashboard INTERNO do cliente. `null` restaura o
 * padrão. O portal do cliente não usa isto: PM e cliente veem os mesmos números.
 */
export async function saveDashboardConfigAction(
  clientId: string,
  config: { kpis: string[]; charts: unknown[] } | null,
): Promise<ClientActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!(user.isAdmin || can(user, "clientes.definir_kpis"))) {
    return { ok: false, error: "Sem permissão para definir os KPIs." };
  }
  if (!(await canAccessClient(user, clientId))) {
    return { ok: false, error: "Cliente não encontrado." };
  }

  let value: { kpis: string[]; charts: unknown[] } | null = null;
  if (config) {
    const kpis = sanitizeKpiKeys(config.kpis, MAX_KPIS);
    if (kpis.length === 0) {
      return { ok: false, error: "Escolha pelo menos um KPI." };
    }
    value = { kpis, charts: sanitizeCharts(config.charts, MAX_CHARTS) };
  }

  await tenantDb((tx) => tx
    .update(clients)
    .set({ dashboardConfig: value, updatedAt: new Date() })
    .where(eq(clients.id, clientId)));
  revalidatePath(`/clientes/${clientId}`);
  return {
    ok: true,
    message: value ? "Dashboard personalizado." : "Dashboard voltou ao padrão.",
  };
}

// --- Exclusão definitiva de cliente ---

async function requireDeleter(clientId: string) {
  const user = await getCurrentUser();
  if (!user) return { error: "Não autenticado." } as const;
  if (!(user.isAdmin || can(user, "clientes.excluir"))) {
    return { error: "Sem permissão para excluir clientes." } as const;
  }
  if (!(await canAccessClient(user, clientId))) {
    return { error: "Cliente não encontrado." } as const;
  }
  return { user } as const;
}

/** O que seria apagado (para a confirmação). */
export async function getClientDeletionSummaryAction(
  clientId: string,
): Promise<{ ok: boolean; error?: string; summary?: ClientDeletionSummary }> {
  const auth = await requireDeleter(clientId);
  if ("error" in auth) return { ok: false, error: auth.error };
  return { ok: true, summary: await clientDeletionSummary(clientId) };
}

export async function deleteClientAction(
  clientId: string,
  confirmName: string,
): Promise<ClientActionResult> {
  const auth = await requireDeleter(clientId);
  if ("error" in auth) return { ok: false, error: auth.error };

  const [client] = await tenantDb((tx) => tx
    .select({ name: clients.name })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1));
  if (!client) return { ok: false, error: "Cliente não encontrado." };
  if (confirmName.trim().toLowerCase() !== client.name.trim().toLowerCase()) {
    return { ok: false, error: "O nome digitado não confere com o do cliente." };
  }

  const res = await deleteClientCascade(clientId);
  if (!res.ok) return { ok: false, error: res.error };

  for (const path of ["/clientes", "/", "/cronograma", "/gestao", "/filas"]) {
    revalidatePath(path);
  }
  return { ok: true, message: `Cliente "${client.name}" excluído.` };
}

// --- Equipe de tráfego do cliente ---

/** Define os Gestores de Tráfego elencados no cliente (substitui a lista). */
export async function setClientTeamAction(
  clientId: string,
  userIds: string[],
): Promise<ClientActionResult> {
  const user = await requireClientAccess(clientId, "clientes.editar");
  const unique = [...new Set(userIds)];
  await tenantDb(async (tx, organizationId) => {
    await tx.delete(clientMembers).where(eq(clientMembers.clientId, clientId));
    if (unique.length > 0) {
      await tx
        .insert(clientMembers)
        .values(
          unique.map((userId) => ({ organizationId, clientId, userId, addedBy: user.id })),
        );
    }
  });
  revalidatePath(`/clientes/${clientId}`);
  revalidatePath("/");
  return { ok: true, message: "Equipe do cliente atualizada." };
}
