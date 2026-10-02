import { db } from "@/db";
import {
  clientIntegrations,
  metricSnapshots,
  type AdPlatform,
} from "@/db/schema";
import { eq, and, desc, ne, or, isNull, lt, sql } from "drizzle-orm";
import {
  resolveProvider,
  isSampleMode,
  AdsApiError,
  PERIODS,
  type Period,
  type MetricsPayload,
} from "./ads";
import { resolveIntegrationCredential } from "./ads/credentials";

/**
 * Coleta e cache de métricas (requisito §9): sempre servimos o último snapshot
 * com "atualizado em"; se a API externa falhar, o snapshot anterior permanece
 * e o dashboard nunca quebra.
 */

/** Idade a partir da qual uma página aberta dispara nova coleta em segundo plano. */
const STALE_AFTER_MS = 3 * 60 * 60 * 1000;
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

  const provider = resolveProvider(integration.platform as AdPlatform);
  const credential = await resolveIntegrationCredential(integration);

  const outcomes = await mapLimit([...PERIODS], CONCURRENCY, async (period) => {
    try {
      const payload = await provider.fetchMetrics({
        externalAccountId: integration.externalAccountId,
        credential,
        period,
      });
      const [inserted] = await db
        .insert(metricSnapshots)
        .values({
          clientId: integration.clientId,
          platform: integration.platform,
          period,
          payload,
        })
        .returning({ id: metricSnapshots.id });
      // Só o snapshot mais recente de cada período é servido: descarta os
      // anteriores para a tabela não crescer sem limite.
      await db
        .delete(metricSnapshots)
        .where(
          and(
            eq(metricSnapshots.clientId, integration.clientId),
            eq(metricSnapshots.platform, integration.platform),
            eq(metricSnapshots.period, period),
            ne(metricSnapshots.id, inserted.id),
          ),
        );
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
 * Sincroniza todas as integrações não pausadas (cron diário). Integrações em
 * erro também são retentadas — o problema pode já ter sido corrigido.
 */
export async function syncAllIntegrations() {
  const integrations = await db
    .select({ id: clientIntegrations.id })
    .from(clientIntegrations)
    .where(ne(clientIntegrations.status, "pausada"));
  const results = await mapLimit(integrations, 2, (i) => syncIntegration(i.id));
  return { total: integrations.length, ok: results.filter((r) => r.ok).length };
}

/**
 * Atualiza em segundo plano as integrações de um cliente cujo último sync é
 * antigo. A "reserva" é atômica (UPDATE ... RETURNING), então duas abas
 * abertas ao mesmo tempo não disparam a mesma coleta duas vezes.
 */
export async function refreshStaleIntegrations(clientId: string) {
  const threshold = new Date(Date.now() - STALE_AFTER_MS);
  const claimed = await db
    .update(clientIntegrations)
    .set({ lastSyncedAt: new Date() })
    .where(
      and(
        eq(clientIntegrations.clientId, clientId),
        ne(clientIntegrations.status, "pausada"),
        or(
          isNull(clientIntegrations.lastSyncedAt),
          lt(clientIntegrations.lastSyncedAt, threshold),
        ),
      ),
    )
    .returning({ id: clientIntegrations.id });
  for (const c of claimed) await syncIntegration(c.id);
  return claimed.length;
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
    .filter((i) => i.status !== "pausada")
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
