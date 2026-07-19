import { db } from "@/db";
import {
  clientIntegrations,
  metricSnapshots,
  type AdPlatform,
} from "@/db/schema";
import { eq, and, desc } from "drizzle-orm";
import { resolveProvider, PERIODS, type Period, type MetricsPayload } from "./ads";
import { decrypt } from "./crypto";

/**
 * Coleta e cache de métricas (requisito §9): sempre servimos o último snapshot
 * com "atualizado em"; se a API externa falhar, o snapshot anterior permanece
 * e o dashboard nunca quebra.
 */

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
  let credential: string | null = null;
  try {
    credential = integration.credentialCipher
      ? decrypt(integration.credentialCipher)
      : null;
  } catch {
    // Segue com credential null; o provider real lançará erro claro.
  }

  let collected = 0;
  let lastError: string | null = null;

  for (const period of PERIODS) {
    try {
      const payload = await provider.fetchMetrics({
        externalAccountId: integration.externalAccountId,
        credential,
        period,
      });
      await db.insert(metricSnapshots).values({
        clientId: integration.clientId,
        platform: integration.platform,
        period,
        payload,
      });
      collected++;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      // Não grava snapshot: mantém o último válido (cache resiliente).
    }
  }

  await db
    .update(clientIntegrations)
    .set({
      status: lastError && collected === 0 ? "erro" : "ativa",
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

/** Sincroniza todas as integrações ativas (cron). */
export async function syncAllIntegrations() {
  const integrations = await db
    .select({ id: clientIntegrations.id })
    .from(clientIntegrations)
    .where(eq(clientIntegrations.status, "ativa"));
  let ok = 0;
  for (const i of integrations) {
    const res = await syncIntegration(i.id);
    if (res.ok) ok++;
  }
  return { total: integrations.length, ok };
}

export interface LatestMetrics {
  payload: MetricsPayload;
  collectedAt: Date;
  platform: AdPlatform;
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
  const integrations = await getClientIntegrations(clientId);
  const blocks: PerformanceBlock[] = [];

  for (const integ of integrations) {
    const platform = integ.platform as AdPlatform;
    const periods: Partial<Record<Period, MetricsPayload>> = {};
    let collectedAt: string | null = null;

    for (const period of PERIODS) {
      const snap = await getLatestSnapshot(clientId, platform, period);
      if (snap) {
        periods[period] = snap.payload;
        const iso = snap.collectedAt.toISOString();
        if (!collectedAt || iso > collectedAt) collectedAt = iso;
      }
    }

    blocks.push({
      platform,
      label: PLATFORM_LABEL[platform],
      collectedAt,
      error: integ.status === "erro" ? integ.lastError : null,
      periods,
    });
  }

  return blocks;
}
