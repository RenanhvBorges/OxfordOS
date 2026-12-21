import "server-only";
import { tenantDb } from "@/lib/tenant-context";
import { aiProviders, AI_PROVIDER, type AiProviderKind } from "@/db/schema";
import { and, desc, eq } from "drizzle-orm";
import { decrypt, encrypt, maskCredential } from "@/lib/crypto";
import { getProvider, ProviderError, type ModelInfo } from "./providers";
import { FALLBACK_MODELS } from "./meta";

/**
 * Chaves de API dos provedores de IA. Cada usuário só vê e usa as próprias.
 * A chave é validada (listagem de modelos) antes de salvar e nunca volta ao
 * navegador: só a máscara com os 4 últimos caracteres.
 *
 * Multi-tenant: a organização vem do contexto (usuário logado ou `runAsOrg`
 * dos agendadores) e entra em todo filtro e insert. A validação da chave na
 * API do provedor fica fora de transação.
 */

export interface ProviderDTO {
  id: string;
  provider: AiProviderKind;
  label: string;
  masked: string;
  updatedAt: string;
}

function toDTO(row: typeof aiProviders.$inferSelect): ProviderDTO {
  let masked = "••••";
  try {
    masked = maskCredential(decrypt(row.apiKeyCipher));
  } catch {
    masked = "(chave ilegível — cadastre de novo)";
  }
  return {
    id: row.id,
    provider: row.provider as AiProviderKind,
    label: row.label,
    masked,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listProviders(ownerId: string): Promise<ProviderDTO[]> {
  const rows = await tenantDb((tx, orgId) =>
    tx
      .select()
      .from(aiProviders)
      .where(and(eq(aiProviders.ownerId, ownerId), eq(aiProviders.organizationId, orgId)))
      .orderBy(desc(aiProviders.createdAt)),
  );
  return rows.map(toDTO);
}

type Result = { ok: true; message: string } | { ok: false; error: string };

export async function createProvider(
  ownerId: string,
  input: { provider: string; label: string; apiKey: string },
): Promise<Result> {
  const kind = input.provider as AiProviderKind;
  if (!AI_PROVIDER.includes(kind)) return { ok: false, error: "Escolha um provedor." };
  const apiKey = input.apiKey.trim();
  const label = input.label.trim() || getProvider(kind).label;
  if (apiKey.length < 10) return { ok: false, error: "Cole a chave de API completa." };
  if (label.length > 80) return { ok: false, error: "Nome muito longo (máx. 80)." };

  try {
    await getProvider(kind).listModels(apiKey);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof ProviderError ? err.message : "Não foi possível validar a chave.",
    };
  }

  await tenantDb((tx, orgId) =>
    tx.insert(aiProviders).values({
      organizationId: orgId,
      ownerId,
      provider: kind,
      label,
      apiKeyCipher: encrypt(apiKey),
    }),
  );
  return { ok: true, message: "Chave validada e salva." };
}

export async function deleteProvider(ownerId: string, id: string): Promise<Result> {
  const res = await tenantDb((tx, orgId) =>
    tx
      .delete(aiProviders)
      .where(and(eq(aiProviders.id, id), eq(aiProviders.ownerId, ownerId), eq(aiProviders.organizationId, orgId)))
      .returning({ id: aiProviders.id }),
  );
  if (res.length === 0) return { ok: false, error: "Chave não encontrada." };
  return { ok: true, message: "Chave removida. Agentes que a usavam ficaram sem provedor." };
}

/** Chave decifrada + tipo, só se pertencer ao dono. Uso interno no servidor. */
export async function resolveProviderKey(
  ownerId: string,
  id: string,
): Promise<{ provider: AiProviderKind; apiKey: string } | null> {
  const [row] = await tenantDb((tx, orgId) =>
    tx
      .select()
      .from(aiProviders)
      .where(and(eq(aiProviders.id, id), eq(aiProviders.ownerId, ownerId), eq(aiProviders.organizationId, orgId)))
      .limit(1),
  );
  if (!row) return null;
  try {
    return { provider: row.provider as AiProviderKind, apiKey: decrypt(row.apiKeyCipher) };
  } catch {
    return null;
  }
}

/** Testa uma chave já salva e devolve os modelos disponíveis. */
export async function listModelsForProvider(
  ownerId: string,
  id: string,
): Promise<{ ok: true; models: ModelInfo[] } | { ok: false; error: string }> {
  const key = await resolveProviderKey(ownerId, id);
  if (!key) return { ok: false, error: "Chave não encontrada ou ilegível." };
  try {
    return { ok: true, models: await getProvider(key.provider).listModels(key.apiKey) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof ProviderError ? err.message : "Falha ao consultar o provedor.",
    };
  }
}

export interface ModelOptions {
  models: ModelInfo[];
  /** true = a API não respondeu e o seletor mostra a lista de reserva. */
  fallback: boolean;
  error?: string;
}

/**
 * Opções do dropdown de modelos de um agente: a lista real da API do provedor
 * (usando a chave do dono) ou, se falhar, uma lista de reserva. Nunca lança.
 */
export async function listModelOptions(ownerId: string, providerId: string): Promise<ModelOptions> {
  const key = await resolveProviderKey(ownerId, providerId);
  if (!key) return { models: [], fallback: false, error: "Chave de IA não encontrada." };
  const res = await listModelsForProvider(ownerId, providerId);
  if (res.ok && res.models.length > 0) return { models: res.models, fallback: false };
  return {
    models: FALLBACK_MODELS[key.provider],
    fallback: true,
    error: res.ok ? "O provedor não devolveu modelos." : res.error,
  };
}
