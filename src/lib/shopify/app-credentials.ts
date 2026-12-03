import "server-only";
import {
  deletePlatformCredential,
  getPlatformCredential,
  savePlatformCredential,
} from "@/lib/ads/credentials";
import { decrypt } from "@/lib/crypto";

/**
 * Credenciais do APP da Shopify (Client ID + Client Secret do Partner
 * Dashboard). São cadastradas por um admin em Administração → Integrações e
 * guardadas CIFRADAS em platform_credentials (chave "shopify_app").
 *
 * Fallback: variáveis SHOPIFY_API_KEY / SHOPIFY_API_SECRET.
 */
export interface ShopifyAppCredentials {
  clientId: string;
  clientSecret: string;
}

export async function getShopifyAppCredentials(): Promise<ShopifyAppCredentials | null> {
  const row = await getPlatformCredential("shopify_app");
  if (row) {
    try {
      const parsed = JSON.parse(decrypt(row.credentialCipher)) as Partial<ShopifyAppCredentials>;
      if (parsed.clientId && parsed.clientSecret) {
        return { clientId: parsed.clientId, clientSecret: parsed.clientSecret };
      }
    } catch {
      // Chave de cifragem trocada ou JSON inválido: cai para o env.
    }
  }
  const clientId = process.env.SHOPIFY_API_KEY;
  const clientSecret = process.env.SHOPIFY_API_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export async function saveShopifyAppCredentials(params: {
  clientId: string;
  clientSecret: string;
  updatedBy: string;
}) {
  await savePlatformCredential({
    platform: "shopify_app",
    credential: JSON.stringify({
      clientId: params.clientId,
      clientSecret: params.clientSecret,
    }),
    // Só o Client ID é público; o secret nunca é exibido.
    accountLabel: `Client ID ${params.clientId}`,
    updatedBy: params.updatedBy,
  });
}

export async function deleteShopifyAppCredentials() {
  await deletePlatformCredential("shopify_app");
}

/** Estado para a tela de administração (sem expor o secret). */
export async function getShopifyAppStatus() {
  const row = await getPlatformCredential("shopify_app");
  const viaDb = Boolean(row);
  const viaEnv =
    !viaDb && Boolean(process.env.SHOPIFY_API_KEY && process.env.SHOPIFY_API_SECRET);
  return {
    connected: viaDb || viaEnv,
    viaEnv,
    label: row?.accountLabel ?? null,
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}
