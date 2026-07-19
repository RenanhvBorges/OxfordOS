import type { AdsProvider, FetchParams, CampaignMetrics } from "./types";
import { sumCampaigns } from "./types";

/**
 * Meta Marketing API (Graph API) — insights por campanha, somente leitura.
 *
 * Requer:
 *  - externalAccountId: id da conta de anúncios (formato "act_<id>").
 *  - credential: access token com escopo ads_read do cliente.
 *  - META_API_VERSION (env, ex: "v21.0").
 *
 * Doc: GET /{ad-account-id}/insights?level=campaign&fields=...&date_preset=...
 */
const API_VERSION = process.env.META_API_VERSION || "v21.0";

interface MetaAction {
  action_type: string;
  value: string;
}
interface MetaInsightRow {
  campaign_id?: string;
  campaign_name?: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  actions?: MetaAction[];
  action_values?: MetaAction[];
  account_currency?: string;
}

// Tipos de ação considerados "conversão" (lead/compra).
const CONVERSION_ACTIONS = new Set([
  "lead",
  "onsite_conversion.lead_grouped",
  "offsite_conversion.fb_pixel_lead",
  "offsite_conversion.fb_pixel_purchase",
  "purchase",
  "omni_purchase",
]);

function sumActions(actions: MetaAction[] | undefined, keys: Set<string>): number {
  if (!actions) return 0;
  return actions
    .filter((a) => keys.has(a.action_type))
    .reduce((s, a) => s + Number(a.value || 0), 0);
}

export const metaAdsProvider: AdsProvider = {
  platform: "meta_ads",
  async fetchMetrics({ externalAccountId, credential, period }: FetchParams) {
    if (!credential) throw new Error("Token de acesso da Meta ausente.");
    const account = externalAccountId.startsWith("act_")
      ? externalAccountId
      : `act_${externalAccountId}`;

    const params = new URLSearchParams({
      level: "campaign",
      fields:
        "campaign_id,campaign_name,spend,impressions,clicks,actions,action_values,account_currency",
      date_preset: period, // last_7d | last_30d
      limit: "200",
      access_token: credential,
    });
    const url = `https://graph.facebook.com/${API_VERSION}/${account}/insights?${params}`;

    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Meta API ${res.status}: ${body.slice(0, 200)}`);
    }
    const json = (await res.json()) as { data?: MetaInsightRow[] };
    const rows = json.data ?? [];
    const currency = rows[0]?.account_currency || "BRL";

    const campaigns: CampaignMetrics[] = rows.map((r) => ({
      campaignId: r.campaign_id || "",
      campaignName: r.campaign_name || "(sem nome)",
      spend: Number(r.spend || 0),
      impressions: Number(r.impressions || 0),
      clicks: Number(r.clicks || 0),
      conversions: sumActions(r.actions, CONVERSION_ACTIONS),
      revenue: sumActions(r.action_values, CONVERSION_ACTIONS),
    }));

    return sumCampaigns(campaigns, currency);
  },
};
