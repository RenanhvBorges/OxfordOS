"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { clientIntegrations, AD_PLATFORM, type AdPlatform } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { getCurrentUser, can } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import { encrypt } from "@/lib/crypto";
import { syncIntegration } from "@/lib/metrics-service";
import { resolveOxfordCredential } from "@/lib/ads/credentials";
import { listMetaAdAccounts, normalizeMetaAccountId } from "@/lib/ads/meta";
import { listGoogleAdAccounts, normalizeCustomerId } from "@/lib/ads/google";
import { AdsApiError, type AdAccount } from "@/lib/ads";

export type IntegrationResult = { ok: boolean; error?: string; message?: string };

/** Conecta uma conta de anúncios ao cliente (ou atualiza a credencial se o ID já estiver conectado). */
export async function saveIntegrationAction(
  clientId: string,
  formData: FormData,
): Promise<IntegrationResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!(can(user, "clientes.gerenciar_integracoes") || user.isAdmin)) {
    return { ok: false, error: "Sem permissão para gerenciar integrações." };
  }
  if (!(await canAccessClient(user, clientId))) {
    return { ok: false, error: "Você não tem acesso a este cliente." };
  }

  const platform = String(formData.get("platform") ?? "") as AdPlatform;
  if (!AD_PLATFORM.includes(platform)) {
    return { ok: false, error: "Plataforma inválida." };
  }
  const rawAccountId = String(formData.get("externalAccountId") ?? "").trim();
  const externalAccountId =
    platform === "meta_ads"
      ? normalizeMetaAccountId(rawAccountId)
      : normalizeCustomerId(rawAccountId);
  if (!rawAccountId || externalAccountId.replace(/\D/g, "") === "") {
    return { ok: false, error: "Informe o ID da conta de anúncios." };
  }
  if (rawAccountId.length > 50) return { ok: false, error: "ID da conta inválido." };
  const rawCredential = String(formData.get("credential") ?? "").trim();
  if (rawCredential.length > 4000) return { ok: false, error: "Credencial longa demais." };

  // Cifra a credencial só se veio uma nova (mantém a anterior se em branco).
  const credentialCipher = rawCredential ? encrypt(rawCredential) : undefined;

  const [match] = await db
    .select()
    .from(clientIntegrations)
    .where(
      and(
        eq(clientIntegrations.clientId, clientId),
        eq(clientIntegrations.platform, platform),
        eq(clientIntegrations.externalAccountId, externalAccountId),
      ),
    )
    .limit(1);

  // Cada conta de anúncios é uma integração própria: conectar uma segunda
  // conta da mesma plataforma NÃO substitui a primeira. Só reconectar o mesmo
  // ID atualiza (ex: novo token) a integração existente.
  let integrationId: string;
  if (match) {
    integrationId = match.id;
    await db
      .update(clientIntegrations)
      .set({
        ...(credentialCipher ? { credentialCipher } : {}),
        status: "ativa",
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(clientIntegrations.id, match.id));
  } else {
    const [created] = await db
      .insert(clientIntegrations)
      .values({
        clientId,
        platform,
        externalAccountId,
        credentialCipher: credentialCipher ?? null,
        status: "ativa",
      })
      .returning({ id: clientIntegrations.id });
    integrationId = created.id;
  }

  // Primeira coleta já na hora: confirma que a conexão funciona.
  const sync = await syncIntegration(integrationId);
  revalidatePath(`/clientes/${clientId}`);
  if (!sync.ok) {
    return { ok: false, error: `Integração salva, mas a coleta falhou: ${sync.error}` };
  }
  return { ok: true, message: "Integração salva e dados coletados." };
}

export async function syncIntegrationAction(
  integrationId: string,
  clientId: string,
): Promise<IntegrationResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!(can(user, "clientes.gerenciar_integracoes") || user.isAdmin)) {
    return { ok: false, error: "Sem permissão." };
  }
  if (!(await canAccessClient(user, clientId))) {
    return { ok: false, error: "Você não tem acesso a este cliente." };
  }
  // A integração precisa ser deste cliente (o acesso foi checado nele).
  const [integration] = await db
    .select({ id: clientIntegrations.id })
    .from(clientIntegrations)
    .where(and(eq(clientIntegrations.id, integrationId), eq(clientIntegrations.clientId, clientId)))
    .limit(1);
  if (!integration) return { ok: false, error: "Integração não encontrada." };
  const res = await syncIntegration(integrationId);
  revalidatePath(`/clientes/${clientId}`);
  if (!res.ok) return { ok: false, error: res.error ?? "Sync sem dados." };
  return { ok: true, message: `Sincronizado (${res.periods} período(s)).` };
}

export async function removeIntegrationAction(
  integrationId: string,
  clientId: string,
): Promise<IntegrationResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!(can(user, "clientes.gerenciar_integracoes") || user.isAdmin)) {
    return { ok: false, error: "Sem permissão." };
  }
  if (!(await canAccessClient(user, clientId))) {
    return { ok: false, error: "Você não tem acesso a este cliente." };
  }
  await db
    .delete(clientIntegrations)
    .where(and(eq(clientIntegrations.id, integrationId), eq(clientIntegrations.clientId, clientId)));
  revalidatePath(`/clientes/${clientId}`);
  return { ok: true, message: "Integração removida." };
}

export type AccountsResult = { ok: boolean; error?: string; accounts?: AdAccount[] };

/** Contas de anúncios visíveis pela conexão da Oxford (para escolher na UI). */
export async function listAdAccountsAction(platform: string): Promise<AccountsResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!(can(user, "clientes.gerenciar_integracoes") || user.isAdmin)) {
    return { ok: false, error: "Sem permissão." };
  }
  if (!AD_PLATFORM.includes(platform as AdPlatform)) {
    return { ok: false, error: "Plataforma inválida." };
  }
  const credential = await resolveOxfordCredential(platform as AdPlatform);
  if (!credential) {
    return {
      ok: false,
      error: "Plataforma ainda não conectada pela agência (Administração → Integrações). Digite o ID manualmente.",
    };
  }
  try {
    const accounts =
      platform === "meta_ads"
        ? await listMetaAdAccounts(credential)
        : await listGoogleAdAccounts(credential);
    return { ok: true, accounts };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof AdsApiError ? err.message : "Não foi possível listar as contas.",
    };
  }
}
