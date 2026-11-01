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
  type PeriodKey,
  type DateRange,
  type MetricsPayload,
} from "./ads";
import { combinePayloads } from "./ads/combine";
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
 * Grava o snapshot de um período. Só o mais recente de cada conta/período é
 * servido: descarta os anteriores para a tabela não crescer sem limite.
 */
async function saveSnapshot(
  integration: typeof clientIntegrations.$inferSelect,
  period: string,
  payload: unknown,
) {
  const [inserted] = await db
    .insert(metricSnapshots)
    .values({
      clientId: integration.clientId,
      platform: integration.platform,
      integrationId: integration.id,
      period,
      payload,
    })
    .returning({ id: metricSnapshots.id });
  await db
    .delete(metricSnapshots)
    .where(
      and(
        eq(metricSnapshots.integrationId, integration.id),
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
      await saveSnapshot(integration, period, sales[period]);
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
      await saveSnapshot(integration, period, payload);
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
export async function clearSnapshots(integrationId: string) {
  await db
    .delete(metricSnapshots)
    .where(eq(metricSnapshots.integrationId, integrationId));
}

/**
 * Filtro de origem: fora do modo de exemplo, nunca serve um snapshot de
 * exemplo antigo como se fosse dado real.
 */
function sourceFilter() {
  return isSampleMode() ? undefined : sql`${metricSnapshots.payload}->>'source' = 'live'`;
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
  periods: Partial<Record<PeriodKey, MetricsPayload>>;
}

/**
 * Monta os blocos de performance (um por plataforma) para os dashboards.
 * Com mais de uma conta na mesma plataforma, os números das contas são somados
 * (totais, campanhas e série diária) — um período só entra se TODAS as contas
 * têm dado dele e na mesma moeda, senão a soma mentiria.
 */
export async function buildPerformanceBlocks(
  clientId: string,
): Promise<PerformanceBlock[]> {
  const [integrations, snapshots] = await Promise.all([
    getClientIntegrations(clientId),
    // Último snapshot de cada (conta, período), numa query só.
    db
      .selectDistinctOn([metricSnapshots.integrationId, metricSnapshots.period])
      .from(metricSnapshots)
      .where(and(eq(metricSnapshots.clientId, clientId), sourceFilter()))
      .orderBy(
        metricSnapshots.integrationId,
        metricSnapshots.period,
        desc(metricSnapshots.collectedAt),
      ),
  ]);

  const active = integrations.filter(
    (i) => i.status !== "pausada" && i.platform !== SHOPIFY_PLATFORM,
  );
  const platforms = [...new Set(active.map((i) => i.platform as AdPlatform))];

  return platforms.map((platform) => {
    const accounts = active.filter((i) => i.platform === platform);
    const periods: Partial<Record<PeriodKey, MetricsPayload>> = {};
    const notes: string[] = [];

    for (const period of PERIODS) {
      const payloads = accounts.map((a) => {
        const snap = snapshots.find(
          (s) => s.integrationId === a.id && s.period === period,
        );
        return snap ? (snap.payload as MetricsPayload) : null;
      });
      if (payloads.some((p) => !p)) continue;
      const parts = payloads as MetricsPayload[];
      if (parts.length === 1) {
        periods[period] = parts[0];
      } else if (new Set(parts.map((p) => p.currency)).size === 1) {
        periods[period] = combinePayloads(parts.map((payload) => ({ platform, payload })));
      } else if (!notes.includes(CURRENCY_NOTE)) {
        notes.push(CURRENCY_NOTE);
      }
    }

    // "Atualizado em": o mais antigo entre as contas (a parte mais velha manda).
    const newestPerAccount = accounts
      .map((a) =>
        snapshots
          .filter((s) => s.integrationId === a.id)
          .map((s) => s.collectedAt.toISOString())
          .sort()
          .pop(),
      )
      .filter((x): x is string => Boolean(x));
    const collectedAt = newestPerAccount.sort()[0] ?? null;

    const errors = accounts
      .filter((a) => a.lastError)
      .map((a) => (accounts.length > 1 ? `${a.externalAccountId}: ${a.lastError}` : a.lastError!));
    const error = [...errors, ...notes].join(" · ") || null;

    return {
      platform,
      label: PLATFORM_LABEL[platform],
      collectedAt,
      error,
      periods,
    };
  });
}

const CURRENCY_NOTE =
  "Contas desta plataforma em moedas diferentes: os totais não são somados.";

/**
 * Dados de um intervalo de datas personalizado, direto das APIs (sem cache:
 * só os períodos padrão são coletados no "Sincronizar"). Devolve blocos no
 * mesmo formato do dashboard, com o resultado em `periods.custom`. A falha de
 * uma conta não derruba as demais: a plataforma sem dado vem com `error`.
 */
export async function fetchCustomRangeBlocks(
  clientId: string,
  range: DateRange,
): Promise<PerformanceBlock[]> {
  const integrations = (await getClientIntegrations(clientId)).filter(
    (i) => i.status !== "pausada" && i.platform !== SHOPIFY_PLATFORM,
  );
  const platforms = [...new Set(integrations.map((i) => i.platform as AdPlatform))];

  const fetched = await mapLimit(integrations, CONCURRENCY, async (integration) => {
    try {
      const provider = resolveProvider(integration.platform as AdPlatform);
      const credential = await resolveIntegrationCredential(integration);
      const payload = await provider.fetchMetrics({
        externalAccountId: integration.externalAccountId,
        credential,
        period: range,
      });
      return { integration, payload, error: null as string | null };
    } catch (err) {
      return { integration, payload: null, error: errorMessage(err) };
    }
  });

  return platforms.map((platform) => {
    const accounts = fetched.filter((f) => f.integration.platform === platform);
    const errors = accounts.filter((a) => a.error).map((a) => a.error!);
    const periods: Partial<Record<PeriodKey, MetricsPayload>> = {};
    let note: string | null = null;

    // Como no dashboard padrão: só soma se TODAS as contas trouxeram dado.
    if (accounts.length > 0 && accounts.every((a) => a.payload)) {
      const parts = accounts.map((a) => a.payload!);
      if (parts.length === 1) {
        periods.custom = parts[0];
      } else if (new Set(parts.map((p) => p.currency)).size === 1) {
        periods.custom = combinePayloads(parts.map((payload) => ({ platform, payload })));
      } else {
        note = CURRENCY_NOTE;
      }
    }

    return {
      platform,
      label: PLATFORM_LABEL[platform],
      collectedAt: new Date().toISOString(),
      error: [...errors, ...(note ? [note] : [])].join(" · ") || null,
      periods,
    };
  });
}
