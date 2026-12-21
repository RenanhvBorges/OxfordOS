"use server";

import { revalidatePath } from "next/cache";
import { withTenant } from "@/lib/db/tenant";
import { clientIntegrations, AD_PLATFORM, type AdPlatform } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { getCurrentUser, can } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import { encrypt } from "@/lib/crypto";
import { syncIntegration } from "@/lib/metrics-service";
import { resolveOxfordCredential, usesOxfordConnections } from "@/lib/ads/credentials";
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
  const rawCredential = String(formData.get("credential") ?? "").trim();

  // Cifra a credencial só se veio uma nova (mantém a anterior se em branco).
  const credentialCipher = rawCredential ? encrypt(rawCredential) : undefined;

  const orgId = user.organizationId;
  const integrationId = await withTenant(orgId, async (tx) => {
    const [match] = await tx
      .select({ id: clientIntegrations.id })
      .from(clientIntegrations)
      .where(
        and(
          eq(clientIntegrations.organizationId, orgId),
          eq(clientIntegrations.clientId, clientId),
          eq(clientIntegrations.platform, platform),
          eq(clientIntegrations.externalAccountId, externalAccountId),
        ),
      )
      .limit(1);

    // Cada conta de anúncios é uma integração própria: conectar uma segunda
    // conta da mesma plataforma NÃO substitui a primeira. Só reconectar o mesmo
    // ID atualiza (ex: novo token) a integração existente.
    if (match) {
      await tx
        .update(clientIntegrations)
        .set({
          ...(credentialCipher ? { credentialCipher } : {}),
          status: "ativa",
          lastError: null,
          updatedAt: new Date(),
        })
        .where(and(eq(clientIntegrations.id, match.id), eq(clientIntegrations.organizationId, orgId)));
      return match.id;
    }
    const [created] = await tx
      .insert(clientIntegrations)
      .values({
        // Org explícita: a sincronização filtra pela organização do usuário.
        organizationId: orgId,
        clientId,
        platform,
        externalAccountId,
        credentialCipher: credentialCipher ?? null,
        status: "ativa",
      })
      .returning({ id: clientIntegrations.id });
    return created.id;
  });

  // Primeira coleta já na hora: confirma que a conexão funciona.
  const sync = await syncIntegration(user.organizationId, integrationId, { clientId });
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
  // clientId: a integração precisa ser do cliente cuja tela fez o pedido.
  const res = await syncIntegration(user.organizationId, integrationId, { clientId });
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
  const orgId = user.organizationId;
  await withTenant(orgId, (tx) =>
    tx
      .delete(clientIntegrations)
      .where(
        and(
          eq(clientIntegrations.id, integrationId),
          eq(clientIntegrations.organizationId, orgId),
          eq(clientIntegrations.clientId, clientId),
        ),
      ),
  );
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
  // Contas da conexão da Oxford: só a Oxford lista (até a Fase 5).
  if (!usesOxfordConnections(user.organizationId)) {
    return { ok: false, error: "Digite o ID da conta manualmente." };
  }
  const credential = await resolveOxfordCredential(platform as AdPlatform);
  if (!credential) {
    return {
      ok: false,
      error: "Plataforma ainda não conectada pela Oxford (Administração → Integrações). Digite o ID manualmente.",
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
