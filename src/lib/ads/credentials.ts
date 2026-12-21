import { db } from "@/db";
import { OXFORD_ORG_ID, platformCredentials, type AdPlatform } from "@/db/schema";
import { eq } from "drizzle-orm";
import { decrypt, encrypt } from "../crypto";

/**
 * Credenciais das plataformas de anúncio. Ordem de prioridade:
 *  1. credencial própria da integração do cliente (raro — contas fora do BM/MCC);
 *  2. conexão da Oxford (tabela platform_credentials, cadastrada pelo Admin);
 *  3. variável de ambiente (META_ACCESS_TOKEN / GOOGLE_ADS_REFRESH_TOKEN).
 *
 * Multi-tenant: os itens 2 e 3 são da OXFORD (modo legado, ADR D3) e a tabela
 * ainda é global. Até a Fase 5 (credenciais por organização), só a Oxford
 * usa, vê ou altera essas conexões — outra organização fica só com a
 * credencial própria da integração (falha fechada).
 */

/** A organização pode usar/gerir as conexões globais da Oxford? */
export function usesOxfordConnections(organizationId: string): boolean {
  return organizationId === OXFORD_ORG_ID;
}

/**
 * Chaves da tabela platform_credentials: as plataformas de anúncio mais as
 * credenciais do app da Shopify (Client ID + Secret, cadastradas na tela).
 */
export type CredentialKey = AdPlatform | "shopify_app";

export async function getPlatformCredential(platform: CredentialKey) {
  const [row] = await db
    .select()
    .from(platformCredentials)
    .where(eq(platformCredentials.platform, platform))
    .limit(1);
  return row ?? null;
}

export async function savePlatformCredential(params: {
  platform: CredentialKey;
  credential: string;
  accountLabel: string | null;
  updatedBy: string;
}) {
  const values = {
    platform: params.platform,
    credentialCipher: encrypt(params.credential),
    accountLabel: params.accountLabel,
    updatedBy: params.updatedBy,
    updatedAt: new Date(),
  };
  await db
    .insert(platformCredentials)
    .values(values)
    .onConflictDoUpdate({ target: platformCredentials.platform, set: values });
}

export async function deletePlatformCredential(platform: CredentialKey) {
  await db.delete(platformCredentials).where(eq(platformCredentials.platform, platform));
}

const ENV_FALLBACK: Record<AdPlatform, string> = {
  meta_ads: "META_ACCESS_TOKEN",
  google_ads: "GOOGLE_ADS_REFRESH_TOKEN",
};

/** Credencial padrão da Oxford para a plataforma (decifrada), ou null. */
export async function resolveOxfordCredential(
  platform: AdPlatform,
): Promise<string | null> {
  const row = await getPlatformCredential(platform);
  if (row) {
    try {
      return decrypt(row.credentialCipher);
    } catch {
      // Chave de cifragem trocada: cai para o env, se houver.
    }
  }
  return process.env[ENV_FALLBACK[platform]] || null;
}

/** Credencial efetiva de uma integração de cliente. */
export async function resolveIntegrationCredential(integration: {
  organizationId: string;
  platform: string;
  credentialCipher: string | null;
}): Promise<string | null> {
  if (integration.credentialCipher) {
    try {
      return decrypt(integration.credentialCipher);
    } catch {
      // Ignora a própria e tenta a da Oxford.
    }
  }
  // Conexão da Oxford só para integrações da Oxford.
  if (!usesOxfordConnections(integration.organizationId)) return null;
  return resolveOxfordCredential(integration.platform as AdPlatform);
}
