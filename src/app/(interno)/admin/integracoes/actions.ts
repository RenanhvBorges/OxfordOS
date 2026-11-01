"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/session";
import {
  savePlatformCredential,
  deletePlatformCredential,
  resolveOxfordCredential,
} from "@/lib/ads/credentials";
import { describeMetaToken, listMetaAdAccounts } from "@/lib/ads/meta";
import {
  listGoogleAdAccounts,
  listGoogleManagerAccounts,
  normalizeCustomerId,
  parseGoogleCredential,
  serializeGoogleCredential,
} from "@/lib/ads/google";
import { syncAllIntegrations } from "@/lib/metrics-service";
import { AdsApiError, type AdAccount } from "@/lib/ads";
import { AD_PLATFORM, type AdPlatform } from "@/db/schema";
import {
  deleteShopifyAppCredentials,
  saveShopifyAppCredentials,
} from "@/lib/shopify/app-credentials";

export type AdminIntegrationResult = {
  ok: boolean;
  error?: string;
  message?: string;
  accounts?: AdAccount[];
};

function fail(err: unknown, fallback: string): AdminIntegrationResult {
  return { ok: false, error: err instanceof AdsApiError ? err.message : fallback };
}

/** Salva o token da Meta (Usuário do Sistema do BM da Oxford) após validá-lo. */
export async function saveMetaTokenAction(token: string): Promise<AdminIntegrationResult> {
  const admin = await requireAdmin();
  const value = token.trim();
  if (!value) return { ok: false, error: "Cole o token de acesso." };
  try {
    const name = await describeMetaToken(value);
    const accounts = await listMetaAdAccounts(value);
    await savePlatformCredential({
      platform: "meta_ads",
      credential: value,
      accountLabel: `${name} · ${accounts.length} conta(s) de anúncios`,
      updatedBy: admin.id,
    });
    revalidatePath("/admin/integracoes");
    return {
      ok: true,
      message: `Meta conectada como ${name}. ${accounts.length} conta(s) de anúncios acessível(is).`,
    };
  } catch (err) {
    return fail(err, "Não foi possível validar o token da Meta.");
  }
}

export async function disconnectPlatformAction(
  platform: string,
): Promise<AdminIntegrationResult> {
  await requireAdmin();
  if (!AD_PLATFORM.includes(platform as AdPlatform)) {
    return { ok: false, error: "Plataforma inválida." };
  }
  await deletePlatformCredential(platform as AdPlatform);
  revalidatePath("/admin/integracoes");
  return { ok: true, message: "Conexão removida." };
}

/** MCCs que a conta Google conectada administra. */
export async function listGoogleManagersAction(): Promise<AdminIntegrationResult> {
  await requireAdmin();
  const raw = await resolveOxfordCredential("google_ads");
  if (!raw) return { ok: false, error: "Google Ads não conectado." };
  try {
    const managers = await listGoogleManagerAccounts(parseGoogleCredential(raw).refreshToken);
    return { ok: true, accounts: managers };
  } catch (err) {
    return fail(err, "Não foi possível listar os MCCs.");
  }
}

/** Define o MCC da Oxford usado como login-customer-id. */
export async function setGoogleMccAction(
  mccId: string,
  mccName: string,
): Promise<AdminIntegrationResult> {
  const admin = await requireAdmin();
  const raw = await resolveOxfordCredential("google_ads");
  if (!raw) return { ok: false, error: "Google Ads não conectado." };
  const id = normalizeCustomerId(mccId);
  if (!id) return { ok: false, error: "Informe o ID do MCC." };
  const cred = parseGoogleCredential(raw);
  await savePlatformCredential({
    platform: "google_ads",
    credential: serializeGoogleCredential({ ...cred, loginCustomerId: id }),
    accountLabel: `${mccName.trim() || "MCC"} (MCC ${id})`,
    updatedBy: admin.id,
  });
  revalidatePath("/admin/integracoes");
  return { ok: true, message: "MCC definido." };
}

/** Testa a conexão listando as contas de anúncios acessíveis. */
export async function testPlatformAction(platform: string): Promise<AdminIntegrationResult> {
  await requireAdmin();
  const raw = await resolveOxfordCredential(platform as AdPlatform);
  if (!raw) return { ok: false, error: "Plataforma não conectada." };
  try {
    const accounts =
      platform === "meta_ads"
        ? await listMetaAdAccounts(raw)
        : await listGoogleAdAccounts(raw);
    return {
      ok: true,
      accounts,
      message: `Conexão OK — ${accounts.length} conta(s) de anúncios acessível(is).`,
    };
  } catch (err) {
    return fail(err, "Falha ao testar a conexão.");
  }
}

export async function syncAllAction(): Promise<AdminIntegrationResult> {
  await requireAdmin();
  const res = await syncAllIntegrations();
  revalidatePath("/clientes");
  return {
    ok: res.ok === res.total,
    message: `${res.ok}/${res.total} integração(ões) atualizada(s).`,
    error:
      res.ok === res.total
        ? undefined
        : `${res.ok}/${res.total} atualizada(s) — veja os erros na página de cada cliente.`,
  };
}

/** Salva o Client ID e o Client Secret do app da Shopify (Partner Dashboard). */
export async function saveShopifyAppAction(
  clientId: string,
  clientSecret: string,
): Promise<AdminIntegrationResult> {
  const admin = await requireAdmin();
  const id = clientId.trim();
  const secret = clientSecret.trim();
  if (!id || !secret) return { ok: false, error: "Informe o Client ID e o Client Secret." };
  if (/\s/.test(id) || /\s/.test(secret)) {
    return { ok: false, error: "Os valores não podem ter espaços." };
  }
  await saveShopifyAppCredentials({ clientId: id, clientSecret: secret, updatedBy: admin.id });
  revalidatePath("/admin/integracoes");
  return { ok: true, message: "Credenciais do app Shopify salvas (cifradas)." };
}

export async function removeShopifyAppAction(): Promise<AdminIntegrationResult> {
  await requireAdmin();
  await deleteShopifyAppCredentials();
  revalidatePath("/admin/integracoes");
  return { ok: true, message: "Credenciais do app Shopify removidas." };
}
