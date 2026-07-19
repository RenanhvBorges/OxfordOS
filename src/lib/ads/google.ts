import type { AdsProvider, FetchParams, CampaignMetrics } from "./types";
import { sumCampaigns } from "./types";

/**
 * Google Ads API — métricas por campanha via GAQL (searchStream), leitura.
 *
 * Requer (env, nível app):
 *  - GOOGLE_ADS_DEVELOPER_TOKEN
 *  - GOOGLE_ADS_CLIENT_ID / GOOGLE_ADS_CLIENT_SECRET (OAuth)
 *  - GOOGLE_ADS_LOGIN_CUSTOMER_ID (MCC, opcional)
 * E por cliente:
 *  - externalAccountId: customerId (só dígitos).
 *  - credential: refresh_token OAuth do cliente.
 *
 * Doc: POST /v17/customers/{customerId}/googleAds:searchStream
 */
const API_VERSION = process.env.GOOGLE_ADS_API_VERSION || "v17";

async function getAccessToken(refreshToken: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_ADS_CLIENT_ID || "",
      client_secret: process.env.GOOGLE_ADS_CLIENT_SECRET || "",
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    throw new Error(`OAuth Google ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error("Sem access_token do Google.");
  return json.access_token;
}

function dateRangeClause(period: FetchParams["period"]): string {
  return period === "last_7d" ? "LAST_7_DAYS" : "LAST_30_DAYS";
}

interface GoogleRow {
  campaign?: { id?: string; name?: string };
  metrics?: {
    costMicros?: string;
    impressions?: string;
    clicks?: string;
    conversions?: number;
    conversionsValue?: number;
  };
}

export const googleAdsProvider: AdsProvider = {
  platform: "google_ads",
  async fetchMetrics({ externalAccountId, credential, period }: FetchParams) {
    if (!credential) throw new Error("Refresh token do Google ausente.");
    const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    if (!developerToken) throw new Error("GOOGLE_ADS_DEVELOPER_TOKEN ausente.");

    const customerId = externalAccountId.replace(/\D/g, "");
    const accessToken = await getAccessToken(credential);

    const query = `
      SELECT campaign.id, campaign.name, metrics.cost_micros,
             metrics.impressions, metrics.clicks, metrics.conversions,
             metrics.conversions_value
      FROM campaign
      WHERE segments.date DURING ${dateRangeClause(period)}
    `;

    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
      "developer-token": developerToken,
      "Content-Type": "application/json",
    };
    if (process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID) {
      headers["login-customer-id"] = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID.replace(
        /\D/g,
        "",
      );
    }

    const res = await fetch(
      `https://googleads.googleapis.com/${API_VERSION}/customers/${customerId}/googleAds:searchStream`,
      { method: "POST", headers, body: JSON.stringify({ query }), cache: "no-store" },
    );
    if (!res.ok) {
      throw new Error(`Google Ads ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }

    // searchStream retorna um array de lotes { results: [...] }.
    const batches = (await res.json()) as { results?: GoogleRow[] }[];
    const rows = batches.flatMap((b) => b.results ?? []);

    const campaigns: CampaignMetrics[] = rows.map((r) => ({
      campaignId: r.campaign?.id || "",
      campaignName: r.campaign?.name || "(sem nome)",
      spend: Number(r.metrics?.costMicros || 0) / 1_000_000,
      impressions: Number(r.metrics?.impressions || 0),
      clicks: Number(r.metrics?.clicks || 0),
      conversions: Number(r.metrics?.conversions || 0),
      revenue: Number(r.metrics?.conversionsValue || 0),
    }));

    return sumCampaigns(campaigns, "BRL");
  },
};
