import { withTenant } from "@/lib/db/tenant";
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
 *
 * Multi-tenant (Fase 2): toda função recebe a organização explicitamente
 * (portal: a do cliente logado; interno: a do colaborador). Cada gravação é
 * uma transação curta: as chamadas às APIs externas (Meta/Google/Shopify)
 * ficam SEMPRE fora de transação, para não prender conexão do pool.
 * Credenciais (`ads/credentials.ts`) ainda são da Oxford: viram por
 * organização na Fase 5.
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
  // Novo snapshot e descarte dos anteriores juntos (sem janela sem dado).
  await withTenant(integration.organizationId, async (tx) => {
    const [inserted] = await tx
      .insert(metricSnapshots)
      .values({
        organizationId: integration.organizationId,
        clientId: integration.clientId,
        platform: integration.platform,
        integrationId: integration.id,
        period,
        payload,
      })
      .returning({ id: metricSnapshots.id });
    await tx
      .delete(metricSnapshots)
      .where(
        and(
          eq(metricSnapshots.integrationId, integration.id),
          eq(metricSnapshots.period, period),
          ne(metricSnapshots.id, inserted.id),
        ),
      );
  });
}

/** Marca o resultado da coleta na integração. */
async function markSynced(
  integration: typeof clientIntegrations.$inferSelect,
  collected: number,
  lastError: string | null,
) {
  await withTenant(integration.organizationId, (tx) =>
    tx
      .update(clientIntegrations)
      .set({
        status: collected === 0 ? "erro" : "ativa",
        lastError,
        lastSyncedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(clientIntegrations.id, integration.id)),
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

  await markSynced(integration, collected, error);
  return { ok: collected > 0, error: error ?? undefined, periods: collected };
}

/**
 * Sincroniza uma integração para todos os períodos. Resiliente a falhas.
 * `clientId`, quando informado, exige que a integração seja desse cliente
 * (quem chama a partir da tela de um cliente).
 */
export async function syncIntegration(
  organizationId: string,
  integrationId: string,
  opts: { clientId?: string } = {},
): Promise<{
  ok: boolean;
  error?: string;
  periods: number;
}> {
  const [integration] = await withTenant(organizationId, (tx) =>
    tx
      .select()
      .from(clientIntegrations)
      .where(
        and(
          eq(clientIntegrations.id, integrationId),
          eq(clientIntegrations.organizationId, organizationId),
          opts.clientId ? eq(clientIntegrations.clientId, opts.clientId) : undefined,
        ),
      )
      .limit(1),
  );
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

  await markSynced(integration, collected, lastError);

  return {
    ok: collected > 0,
    error: lastError ?? undefined,
    periods: collected,
  };
}

/**
 * Sincroniza as integrações não pausadas de UMA organização (botão
 * "Sincronizar todos" em Administração → Integrações). Integrações em erro
 * também são retentadas.
 */
export async function syncAllIntegrations(organizationId: string) {
  const integrations = await withTenant(organizationId, (tx) =>
    tx
      .select({ id: clientIntegrations.id })
      .from(clientIntegrations)
      .where(
        and(
          eq(clientIntegrations.organizationId, organizationId),
          ne(clientIntegrations.status, "pausada"),
        ),
      ),
  );
  const results = await mapLimit(integrations, 2, (i) => syncIntegration(organizationId, i.id));
  return { total: integrations.length, ok: results.filter((r) => r.ok).length };
}

/** Descarta os snapshots de uma integração (ex: trocou a conta de anúncios). */
export async function clearSnapshots(organizationId: string, integrationId: string) {
  await withTenant(organizationId, (tx) =>
    tx
      .delete(metricSnapshots)
      .where(
        and(
          eq(metricSnapshots.organizationId, organizationId),
          eq(metricSnapshots.integrationId, integrationId),
        ),
      ),
  );
}

/**
 * Filtro de origem: fora do modo de exemplo, nunca serve um snapshot de
 * exemplo antigo como se fosse dado real.
 */
function sourceFilter() {
  return isSampleMode() ? undefined : sql`${metricSnapshots.payload}->>'source' = 'live'`;
}

/**
 * Integrações de um cliente (para saber quais plataformas exibir). Traz a
 * linha inteira, inclusive a credencial cifrada: uso só no servidor.
 */
export async function getClientIntegrations(organizationId: string, clientId: string) {
  return withTenant(organizationId, (tx) =>
    tx
      .select()
      .from(clientIntegrations)
      .where(
        and(
          eq(clientIntegrations.organizationId, organizationId),
          eq(clientIntegrations.clientId, clientId),
        ),
      ),
  );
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
  organizationId: string,
  clientId: string,
): Promise<PerformanceBlock[]> {
  const [integrations, snapshots] = await Promise.all([
    getClientIntegrations(organizationId, clientId),
    // Último snapshot de cada (conta, período), numa query só.
    withTenant(organizationId, (tx) =>
      tx
        .selectDistinctOn([metricSnapshots.integrationId, metricSnapshots.period])
        .from(metricSnapshots)
        .where(
          and(
            eq(metricSnapshots.organizationId, organizationId),
            eq(metricSnapshots.clientId, clientId),
            sourceFilter(),
          ),
        )
        .orderBy(
          metricSnapshots.integrationId,
          metricSnapshots.period,
          desc(metricSnapshots.collectedAt),
        ),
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
  organizationId: string,
  clientId: string,
  range: DateRange,
): Promise<PerformanceBlock[]> {
  const integrations = (await getClientIntegrations(organizationId, clientId)).filter(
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
