import type { AdPlatform } from "@/db/schema";
import type { SalesUtmRow } from "./types";

/**
 * Cruza as vendas da Shopify (por UTM) com as campanhas de anúncio.
 *
 * Para uma venda contar numa campanha, o anúncio precisa mandar o utm_campaign
 * com o ID da campanha (recomendado — não muda se renomearem) ou com o nome:
 *  - Meta:   utm_source=facebook&utm_campaign={{campaign.id}}
 *  - Google: utm_source=google&utm_campaign={campaignid}   (ValueTrack)
 */
export interface AdCampaignRef {
  platform: AdPlatform;
  id: string;
  name: string;
}

export interface AttributedSales {
  orders: number;
  revenue: number;
}

/** utm_source que indicam cada plataforma (usado só para desempatar nomes iguais). */
const SOURCE_ALIASES: Record<AdPlatform, string[]> = {
  meta_ads: ["facebook", "fb", "meta", "instagram", "ig", "facebook_ads", "meta_ads", "an"],
  google_ads: ["google", "adwords", "google_ads", "googleads", "gads", "youtube"],
};

export function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export const campaignKey = (platform: AdPlatform, id: string) => `${platform}:${id}`;

export function attributeSales(
  utm: SalesUtmRow[],
  campaigns: AdCampaignRef[],
): { byCampaign: Map<string, AttributedSales>; unmatched: SalesUtmRow[] } {
  const byId = new Map<string, AdCampaignRef[]>();
  const byName = new Map<string, AdCampaignRef[]>();
  const push = (m: Map<string, AdCampaignRef[]>, k: string, c: AdCampaignRef) => {
    if (!k) return;
    const list = m.get(k);
    if (list) list.push(c);
    else m.set(k, [c]);
  };
  for (const c of campaigns) {
    push(byId, c.id.toLowerCase(), c);
    push(byName, normalizeName(c.name), c);
  }

  const byCampaign = new Map<string, AttributedSales>();
  const unmatched: SalesUtmRow[] = [];

  for (const row of utm) {
    if (!row.campaign) {
      unmatched.push(row);
      continue;
    }
    const candidates = byId.get(row.campaign) ?? byName.get(normalizeName(row.campaign)) ?? [];
    let pick: AdCampaignRef | undefined = candidates[0];
    if (candidates.length > 1 && row.source) {
      pick =
        candidates.find((c) => SOURCE_ALIASES[c.platform].includes(row.source)) ?? candidates[0];
    }
    if (!pick) {
      unmatched.push(row);
      continue;
    }
    const key = campaignKey(pick.platform, pick.id);
    const acc = byCampaign.get(key) ?? { orders: 0, revenue: 0 };
    acc.orders += row.orders;
    acc.revenue += row.revenue;
    byCampaign.set(key, acc);
  }
  return { byCampaign, unmatched };
}
