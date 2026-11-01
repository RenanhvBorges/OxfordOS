import { db } from "@/db";
import {
  clientIntegrations,
  metricSnapshots,
  type AdPlatform,
} from "@/db/schema";
import { eq, and, desc, ne, sql } from "drizzle-orm";
import {
  resolveProvider,
  isSampleMode,
  AdsApiError,
  PERIODS,
  type Period,
  type MetricsPayload,
} from "./ads";
import { resolveIntegrationCredential } from "./ads/credentials";
import { collectShopifySales } from "./shopify/sync";

/**
 * Coleta e cache de métricas (requisito §9): sempre servimos o último snapshot
 * com "atualizado em"; se a API externa falhar, o snapshot anterior permanece
 * e o dashboard nunca quebra. A coleta é MANUAL (botões "Sincronizar"):
 * decisão da Oxford — sem rotina automática por enquanto.
 */

/** Plataforma de vendas (não é anúncio): fica em client_integrations, mas fora dos blocos de anúncio. */
export const SHOPIFY_PLATFORM = "shopify";

/** Chamadas simultâneas por sync (evita estourar limite de taxa das APIs). */
const CONCURRENCY = 4;

function errorMessage(err: unknown): string {
  if (err instanceof AdsApiError) return err.message;
  const msg = err instanceof Error ? err.message : String(err);
  return `Falha ao coletar: ${msg.slice(0, 200)}`;
}

/** Executa `fn` sobre os itens com no máximo `limit` em paralelo. */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Grava o snapshot de um período. Só o mais recente de cada período é
 * servido: descarta os anteriores para a tabela não crescer sem limite.
 */
async function saveSnapshot(
  clientId: string,
  platform: string,
  period: Period,
  payload: unknown,
) {
  const [inserted] = await db
    .insert(metricSnapshots)
    .values({ clientId, platform, period, payload })
    .returning({ id: metricSnapshots.id });
  await db
    .delete(metricSnapshots)
    .where(
      and(
        eq(metricSnapshots.clientId, clientId),
        eq(metricSnapshots.platform, platform),
        eq(metricSnapshots.period, period),
        ne(metricSnapshots.id, inserted.id),
      ),
    );
}

/** Vendas da Shopify: busca os pedidos uma vez e grava um snapshot por período. */
async function syncShopifyIntegration(
  integration: typeof clientIntegrations.$inferSelect,
): Promise<{ ok: boolean; error?: string; periods: number }> {
  let error: string | null = null;
  let collected = 0;
  try {
    const token = await resolveIntegrationCredential(integration);
    if (!token) {
      throw new AdsApiError("Loja desconectada — conecte a Shopify novamente.");
    }
    const sales = await collectShopifySales(integration.externalAccountId, token);
    for (const period of PERIODS) {
      await saveSnapshot(integration.clientId, integration.platform, period, sales[period]);
      collected++;
    }
  } catch (err) {
    // Mantém o último snapshot válido (cache resiliente).
    error = errorMessage(err);
  }

  await db
    .update(clientIntegrations)
    .set({
      status: collected === 0 ? "erro" : "ativa",
      lastError: error,
      lastSyncedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(clientIntegrations.id, integration.id));
  return { ok: collected > 0, error: error ?? undefined, periods: collected };
}

/** Sincroniza uma integração para todos os períodos. Resiliente a falhas. */
export async function syncIntegration(integrationId: string): Promise<{
  ok: boolean;
  error?: string;
  periods: number;
}> {
  const [integration] = await db
    .select()
    .from(clientIntegrations)
    .where(eq(clientIntegrations.id, integrationId))
    .limit(1);
  if (!integration) return { ok: false, error: "Integração não encontrada.", periods: 0 };
  if (integration.status === "pausada") {
    return { ok: false, error: "Integração pausada.", periods: 0 };
  }

  if (integration.platform === SHOPIFY_PLATFORM) {
    return syncShopifyIntegration(integration);
  }

  const provider = resolveProvider(integration.platform as AdPlatform);
  const credential = await resolveIntegrationCredential(integration);

  const outcomes = await mapLimit([...PERIODS], CONCURRENCY, async (period) => {
    try {
      const payload = await provider.fetchMetrics({
        externalAccountId: integration.externalAccountId,
        credential,
        period,
      });
      await saveSnapshot(integration.clientId, integration.platform, period, payload);
      return null;
    } catch (err) {
      // Não grava snapshot: mantém o último válido (cache resiliente).
      return errorMessage(err);
    }
  });

  const errors = outcomes.filter((e): e is string => e !== null);
  const collected = outcomes.length - errors.length;
  const lastError = errors[0] ?? null;

  await db
    .update(clientIntegrations)
    .set({
      status: collected === 0 ? "erro" : "ativa",
      lastError,
      lastSyncedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(clientIntegrations.id, integrationId));

  return {
    ok: collected > 0,
    error: lastError ?? undefined,
    periods: collected,
  };
}

/**
 * Sincroniza todas as integrações não pausadas (botão "Sincronizar todos" em
 * Administração → Integrações). Integrações em erro também são retentadas.
 */
export async function syncAllIntegrations() {
  const integrations = await db
    .select({ id: clientIntegrations.id })
    .from(clientIntegrations)
    .where(ne(clientIntegrations.status, "pausada"));
  const results = await mapLimit(integrations, 2, (i) => syncIntegration(i.id));
  return { total: integrations.length, ok: results.filter((r) => r.ok).length };
}


/** Descarta os snapshots de uma integração (ex: trocou a conta de anúncios). */
export async function clearSnapshots(clientId: string, platform: string) {
  await db
    .delete(metricSnapshots)
    .where(
      and(eq(metricSnapshots.clientId, clientId), eq(metricSnapshots.platform, platform)),
    );
}

export interface LatestMetrics {
  payload: MetricsPayload;
  collectedAt: Date;
  platform: AdPlatform;
}

/**
 * Filtro de origem: fora do modo de exemplo, nunca serve um snapshot de
 * exemplo antigo como se fosse dado real.
 */
function sourceFilter() {
  return isSampleMode() ? undefined : sql`${metricSnapshots.payload}->>'source' = 'live'`;
}

/** Último snapshot de um cliente/plataforma/período (o cache servido). */
export async function getLatestSnapshot(
  clientId: string,
  platform: AdPlatform,
  period: Period,
): Promise<LatestMetrics | null> {
  const [row] = await db
    .select()
    .from(metricSnapshots)
    .where(
      and(
        eq(metricSnapshots.clientId, clientId),
        eq(metricSnapshots.platform, platform),
        eq(metricSnapshots.period, period),
        sourceFilter(),
      ),
    )
    .orderBy(desc(metricSnapshots.collectedAt))
    .limit(1);
  if (!row) return null;
  return {
    payload: row.payload as MetricsPayload,
    collectedAt: row.collectedAt,
    platform,
  };
}

/** Integrações de um cliente (para saber quais plataformas exibir). */
export async function getClientIntegrations(clientId: string) {
  return db
    .select()
    .from(clientIntegrations)
    .where(eq(clientIntegrations.clientId, clientId));
}

export const PLATFORM_LABEL: Record<AdPlatform, string> = {
  meta_ads: "Meta Ads",
  google_ads: "Google Ads",
};

export interface PerformanceBlock {
  platform: AdPlatform;
  label: string;
  collectedAt: string | null;
  error: string | null;
  periods: Partial<Record<Period, MetricsPayload>>;
}

/** Monta os blocos de performance (por plataforma) para os dashboards. */
export async function buildPerformanceBlocks(
  clientId: string,
): Promise<PerformanceBlock[]> {
  const [integrations, snapshots] = await Promise.all([
    getClientIntegrations(clientId),
    // Último snapshot de cada (plataforma, período), numa query só.
    db
      .selectDistinctOn([metricSnapshots.platform, metricSnapshots.period])
      .from(metricSnapshots)
      .where(and(eq(metricSnapshots.clientId, clientId), sourceFilter()))
      .orderBy(
        metricSnapshots.platform,
        metricSnapshots.period,
        desc(metricSnapshots.collectedAt),
      ),
  ]);

  return integrations
    .filter((i) => i.status !== "pausada" && i.platform !== SHOPIFY_PLATFORM)
    .map((integ) => {
      const platform = integ.platform as AdPlatform;
      const periods: Partial<Record<Period, MetricsPayload>> = {};
      let collectedAt: string | null = null;
      for (const snap of snapshots) {
        if (snap.platform !== platform) continue;
        periods[snap.period as Period] = snap.payload as MetricsPayload;
        const iso = snap.collectedAt.toISOString();
        if (!collectedAt || iso > collectedAt) collectedAt = iso;
      }
      return {
        platform,
        label: PLATFORM_LABEL[platform],
        collectedAt,
        error: integ.lastError,
        periods,
      };
    });
}
