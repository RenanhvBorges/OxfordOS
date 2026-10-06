import { createHmac } from "crypto";
import type {
  AdsProvider,
  FetchParams,
  CampaignMetrics,
  AdAccount,
  DailyPoint,
} from "./types";
import { sumCampaigns, fillDailyGaps, AdsApiError } from "./types";

/**
 * Meta Marketing API (Graph API) — insights por campanha, somente leitura.
 *
 * Credencial: token de acesso com escopo `ads_read`. O recomendado é o token
 * do Usuário do Sistema do Business Manager da Oxford (não expira e enxerga
 * todas as contas de clientes compartilhadas com o BM). Cadastrado uma vez em
 * Administração → Integrações; uma integração pode ter um token próprio.
 *
 * Env opcionais: META_API_VERSION (padrão v26.0) e META_APP_SECRET (ativa o
 * appsecret_proof, exigido se o app tiver "Require App Secret" ligado).
 *
 * Doc: GET /{ad-account-id}/insights?level=campaign&date_preset=...
 */
const API_VERSION = process.env.META_API_VERSION || "v26.0";
const GRAPH = `https://graph.facebook.com/${API_VERSION}`;
const MAX_PAGES = 20;

interface MetaAction {
  action_type: string;
  value: string;
}
interface MetaInsightRow {
  date_start?: string;
  campaign_id?: string;
  campaign_name?: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  actions?: MetaAction[];
  action_values?: MetaAction[];
  account_currency?: string;
}
interface MetaPage<T> {
  data?: T[];
  paging?: { next?: string };
  error?: MetaErrorBody;
}
interface MetaErrorBody {
  message?: string;
  code?: number;
  error_subcode?: number;
  error_user_msg?: string;
}

/**
 * Tipos de ação por resultado, em ordem de preferência. A Meta reporta o
 * mesmo evento sob vários action_types (ex: "lead" já inclui o lead do pixel
 * e o do formulário) — somá-los contaria o mesmo lead 2 ou 3 vezes. Por isso
 * usamos só o primeiro tipo presente de cada grupo.
 */
const LEAD_TYPES = [
  "lead",
  "onsite_conversion.lead_grouped",
  "offsite_conversion.fb_pixel_lead",
];
const PURCHASE_TYPES = [
  "omni_purchase",
  "purchase",
  "offsite_conversion.fb_pixel_purchase",
];
const MESSAGE_TYPES = ["onsite_conversion.messaging_conversation_started_7d"];

function pickAction(actions: MetaAction[] | undefined, types: string[]): number {
  if (!actions) return 0;
  for (const type of types) {
    const hit = actions.find((a) => a.action_type === type);
    if (hit) return Number(hit.value || 0);
  }
  return 0;
}

/** Métricas de uma linha de insights (campanha ou dia). */
function rowMetrics(r: MetaInsightRow) {
  const leads = pickAction(r.actions, LEAD_TYPES);
  const purchases = pickAction(r.actions, PURCHASE_TYPES);
  const messages = pickAction(r.actions, MESSAGE_TYPES);
  return {
    spend: Number(r.spend || 0),
    impressions: Number(r.impressions || 0),
    clicks: Number(r.clicks || 0),
    conversions: leads + purchases + messages,
    revenue: pickAction(r.action_values, PURCHASE_TYPES),
    leads,
    purchases,
    messages,
  };
}

function authParams(token: string): Record<string, string> {
  const params: Record<string, string> = { access_token: token };
  const secret = process.env.META_APP_SECRET;
  if (secret) {
    params.appsecret_proof = createHmac("sha256", secret)
      .update(token)
      .digest("hex");
  }
  return params;
}

/** Traduz o erro da Graph API para uma mensagem acionável. */
function describeError(status: number, err: MetaErrorBody | undefined): string {
  const code = err?.code;
  const base = err?.error_user_msg || err?.message || `HTTP ${status}`;
  if (code === 190) {
    return "Token da Meta inválido ou expirado — gere um novo em Administração → Integrações.";
  }
  if (code === 10 || code === 200 || (code && code >= 200 && code < 300)) {
    return `Sem permissão nesta conta de anúncios (o token precisa de ads_read e acesso à conta). ${base}`;
  }
  if (code === 100 && err?.error_subcode === 33) {
    return "Conta de anúncios não encontrada ou não compartilhada com o Business Manager da Oxford.";
  }
  if (code === 4 || code === 17 || code === 32 || code === 613 || code === 80004) {
    return "Limite de chamadas da Meta atingido — tente de novo em alguns minutos.";
  }
  return `Meta API: ${base}`;
}

async function graphGet<T>(url: string): Promise<MetaPage<T>> {
  const res = await fetch(url, { cache: "no-store" });
  const json = (await res.json().catch(() => ({}))) as MetaPage<T>;
  if (!res.ok || json.error) {
    throw new AdsApiError(describeError(res.status, json.error));
  }
  return json;
}

/** Segue a paginação da Graph API (com limite de segurança). */
async function graphGetAll<T>(firstUrl: string): Promise<T[]> {
  const rows: T[] = [];
  let url: string | undefined = firstUrl;
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const json: MetaPage<T> = await graphGet<T>(url);
    rows.push(...(json.data ?? []));
    url = json.paging?.next;
  }
  return rows;
}

export function normalizeMetaAccountId(id: string): string {
  const digits = id.trim().replace(/^act_/, "").replace(/\D/g, "");
  return `act_${digits}`;
}

/** Preset da Meta ou intervalo personalizado (time_range). */
function dateParams(period: FetchParams["period"]): Record<string, string> {
  return typeof period === "string"
    ? { date_preset: period }
    : { time_range: JSON.stringify({ since: period.since, until: period.until }) };
}

export const metaAdsProvider: AdsProvider = {
  platform: "meta_ads",
  async fetchMetrics({ externalAccountId, credential, period }: FetchParams) {
    if (!credential) {
      throw new AdsApiError(
        "Meta não conectada — cadastre o token em Administração → Integrações.",
      );
    }
    const account = normalizeMetaAccountId(externalAccountId);

    const params = new URLSearchParams({
      level: "campaign",
      fields:
        "campaign_id,campaign_name,spend,impressions,clicks,actions,action_values,account_currency",
      ...dateParams(period),
      // Mesma janela de atribuição configurada na conta (bate com o
      // Gerenciador de Anúncios).
      use_account_attribution_setting: "true",
      limit: "500",
      ...authParams(credential),
    });
    const rows = await graphGetAll<MetaInsightRow>(
      `${GRAPH}/${account}/insights?${params}`,
    );

    let currency = rows[0]?.account_currency;
    if (!currency) {
      // Período sem entrega: busca a moeda da conta para exibir certo.
      const info = await fetch(
        `${GRAPH}/${account}?${new URLSearchParams({ fields: "currency", ...authParams(credential) })}`,
        { cache: "no-store" },
      )
        .then((r) => r.json() as Promise<{ currency?: string }>)
        .catch(() => ({ currency: undefined }));
      currency = info.currency || "BRL";
    }

    const campaigns: CampaignMetrics[] = rows.map((r) => ({
      campaignId: r.campaign_id || "",
      campaignName: r.campaign_name || "(sem nome)",
      ...rowMetrics(r),
    }));

    // Série diária do mesmo período (base dos gráficos). Falha aqui não
    // derruba a coleta: os totais e as campanhas continuam valendo.
    let daily: DailyPoint[] | undefined;
    let dailyError: string | undefined;
    try {
      const dailyParams = new URLSearchParams({
        level: "account",
        time_increment: "1",
        fields: "spend,impressions,clicks,actions,action_values",
        ...dateParams(period),
        use_account_attribution_setting: "true",
        limit: "100",
        ...authParams(credential),
      });
      const dayRows = await graphGetAll<MetaInsightRow>(
        `${GRAPH}/${account}/insights?${dailyParams}`,
      );
      daily = fillDailyGaps(
        dayRows
          .filter((r) => r.date_start)
          .map((r) => ({ date: r.date_start!, ...rowMetrics(r) })),
      );
    } catch (err) {
      dailyError = err instanceof Error ? err.message : String(err);
    }

    return { ...sumCampaigns(campaigns, currency), daily, dailyError, source: "live" };
  },
};

/** Nome do usuário dono do token (para validar a conexão). */
export async function describeMetaToken(token: string): Promise<string> {
  const params = new URLSearchParams({ fields: "name", ...authParams(token) });
  const res = await fetch(`${GRAPH}/me?${params}`, { cache: "no-store" });
  const json = (await res.json().catch(() => ({}))) as {
    name?: string;
    error?: MetaErrorBody;
  };
  if (!res.ok || json.error) {
    throw new AdsApiError(describeError(res.status, json.error));
  }
  return json.name || "Usuário Meta";
}

/** Contas de anúncios que o token enxerga. */
export async function listMetaAdAccounts(token: string): Promise<AdAccount[]> {
  const params = new URLSearchParams({
    fields: "name,account_id,currency",
    limit: "200",
    ...authParams(token),
  });
  const rows = await graphGetAll<{
    name?: string;
    account_id?: string;
    currency?: string;
  }>(`${GRAPH}/me/adaccounts?${params}`);
  return rows
    .filter((r) => r.account_id)
    .map((r) => ({
      id: `act_${r.account_id}`,
      name: r.name || `act_${r.account_id}`,
      currency: r.currency,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
