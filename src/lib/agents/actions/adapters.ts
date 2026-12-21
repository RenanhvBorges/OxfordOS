import "server-only";
import { createHmac } from "crypto";
import { AdsApiError } from "@/lib/ads/types";
import { exchangeRefreshToken, normalizeCustomerId, parseGoogleCredential } from "@/lib/ads/google";
import { normalizeMetaAccountId } from "@/lib/ads/meta";
import type { ObjectType } from "./catalog";

/**
 * Chamadas de LEITURA ao vivo e ESCRITA nas plataformas, só dos agentes (PRD §12.3/12.4).
 * Módulo isolado: não altera nada de lib/ads; reaproveita só a leitura de credenciais e
 * funções puras exportadas por lá. Chamadas sequenciais, com intervalo mínimo por
 * plataforma e tempo limite, para não esgotar a cota usada pelos dashboards.
 *
 * ATENÇÃO (a confirmar na 1ª execução real): o formato REST de cada `mutate` do Google e o
 * escopo `ads_management` do token da Meta não puderam ser testados aqui; por isso o modo
 * simulação vem ligado por padrão e toda escrita é conferida por leitura logo depois.
 */

const META_VERSION = process.env.META_API_VERSION || "v26.0";
const META = `https://graph.facebook.com/${META_VERSION}`;
const GOOGLE_VERSION = process.env.GOOGLE_ADS_API_VERSION || "v25";
const GOOGLE = `https://googleads.googleapis.com/${GOOGLE_VERSION}`;
const TIMEOUT_MS = 15_000;
const MIN_GAP_MS = 400;

export type Platform = "meta_ads" | "google_ads";

/** Estado normalizado de um objeto (campanha/conjunto/anúncio). */
export interface ObjectState {
  type: ObjectType;
  id: string;
  name: string;
  /** ACTIVE | PAUSED | outro valor cru da plataforma. */
  status: string;
  /** Orçamento diário em unidades da moeda (ex: reais), se o objeto tem. */
  dailyBudget: number | null;
  /** Por que não há orçamento editável (lifetime, compartilhado, no nível acima...). */
  budgetNote: string | null;
  currency: string;
}

export interface ListedObject {
  id: string;
  name: string;
  status: string;
  dailyBudget: number | null;
  parentId?: string;
}

export interface Adapter {
  platform: Platform;
  accountId: string;
  list(type: ObjectType, opts: { parentId?: string; limit: number }): Promise<ListedObject[]>;
  getState(type: ObjectType, id: string): Promise<ObjectState>;
  setStatus(state: ObjectState, status: "ACTIVE" | "PAUSED"): Promise<void>;
  setDailyBudget(state: ObjectState, amount: number): Promise<void>;
}

// ---- infraestrutura ----

const lastCall: Record<string, number> = {};
async function throttle(platform: Platform) {
  const wait = (lastCall[platform] ?? 0) + MIN_GAP_MS - Date.now();
  lastCall[platform] = Math.max(Date.now(), lastCall[platform] ?? 0) + (wait > 0 ? wait : 0);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

const DIGITS = /^\d{1,20}$/;
export function isPlatformId(platform: Platform, type: ObjectType, id: string): boolean {
  if (platform === "google_ads" && type === "anuncio") return /^\d{1,20}~\d{1,20}$/.test(id);
  return DIGITS.test(id);
}

// Moedas sem casas decimais na Meta (valores em unidades inteiras, não em centavos).
const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "HUF", "TWD", "PYG", "UGX", "XAF", "XOF", "KMF", "GNF", "RWF"]);
const metaOffset = (cur: string) => (ZERO_DECIMAL.has(cur.toUpperCase()) ? 1 : 100);

// ---- Meta ----

interface MetaErr {
  message?: string;
  code?: number;
  error_user_msg?: string;
}
function metaMessage(status: number, e: MetaErr | undefined): string {
  return metaMessageRaw(status, e).slice(0, 300);
}
function metaMessageRaw(status: number, e: MetaErr | undefined): string {
  if (e?.code === 190) return "Token da Meta inválido ou expirado — gere um novo em Administração → Integrações.";
  if (e?.code === 10 || e?.code === 200 || (e?.code && e.code >= 200 && e.code < 300)) {
    return `Sem permissão para alterar nesta conta (o token precisa do escopo ads_management e acesso à conta). ${e?.error_user_msg || e?.message || ""}`.trim();
  }
  if (e?.code === 4 || e?.code === 17 || e?.code === 32 || e?.code === 613 || e?.code === 80004) {
    return "Limite de chamadas da Meta atingido — tente de novo em alguns minutos.";
  }
  return `Meta API: ${e?.error_user_msg || e?.message || `HTTP ${status}`}`;
}

function metaAuth(token: string): Record<string, string> {
  const out: Record<string, string> = { access_token: token };
  const secret = process.env.META_APP_SECRET;
  if (secret) out.appsecret_proof = createHmac("sha256", secret).update(token).digest("hex");
  return out;
}

export function metaAdapter(accountExternalId: string, token: string): Adapter {
  const account = normalizeMetaAccountId(accountExternalId);
  const accountDigits = account.replace("act_", "");
  let currencyCache: string | null = null;

  // Token no corpo (POST) ou no cabeçalho do GET: nunca na URL, para não aparecer em logs de requisição.
  async function call<T>(method: "GET" | "POST", path: string, params: Record<string, string>): Promise<T> {
    await throttle("meta_ads");
    const auth = metaAuth(token);
    let res: Response;
    try {
      if (method === "GET") {
        // Token no cabeçalho; appsecret_proof (hash, não o segredo) vai na query, como a Meta exige.
        const q = new URLSearchParams({ ...params, ...(auth.appsecret_proof ? { appsecret_proof: auth.appsecret_proof } : {}) });
        res = await fetch(`${META}/${path}?${q}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } else {
        res = await fetch(`${META}/${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ ...params, ...auth }),
          cache: "no-store",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      }
    } catch {
      throw new AdsApiError("A Meta não respondeu a tempo.");
    }
    const json = (await res.json().catch(() => ({}))) as T & { error?: MetaErr };
    if (!res.ok || json.error) throw new AdsApiError(metaMessage(res.status, json.error));
    return json;
  }

  async function currency(): Promise<string> {
    if (!currencyCache) {
      const r = await call<{ currency?: string }>("GET", account, { fields: "currency" });
      currencyCache = r.currency || "BRL";
    }
    return currencyCache;
  }

  const EDGE: Record<ObjectType, string> = { campanha: "campaigns", conjunto: "adsets", anuncio: "ads" };

  return {
    platform: "meta_ads",
    accountId: account,
    async list(type, { parentId, limit }) {
      if (parentId && !/^\d{1,25}$/.test(parentId)) throw new AdsApiError("pai_id inválido (só dígitos).");
      const cur = await currency();
      const base = parentId ? `${parentId}/${EDGE[type]}` : `${account}/${EDGE[type]}`;
      const fields = ["id", "name", "status", "effective_status", "campaign_id", "adset_id"];
      if (type !== "anuncio") fields.push("daily_budget");
      const r = await call<{ data?: Record<string, string>[] }>("GET", base, { fields: fields.join(","), limit: String(limit) });
      return (r.data ?? []).map((o) => ({
        id: o.id,
        name: o.name,
        status: o.effective_status && o.effective_status !== o.status ? `${o.status} (${o.effective_status})` : o.status,
        dailyBudget: o.daily_budget ? Number(o.daily_budget) / metaOffset(cur) : null,
        parentId: o.adset_id || o.campaign_id,
      }));
    },
    async getState(type, id) {
      const fields = "id,name,status,effective_status,daily_budget,lifetime_budget,account_id";
      const o = await call<Record<string, string>>("GET", id, { fields });
      // O token da Oxford enxerga várias contas: o objeto TEM que ser da conta deste cliente.
      if (String(o.account_id ?? "").replace(/\D/g, "") !== accountDigits) {
        throw new AdsApiError("Este objeto não pertence à conta de anúncios do cliente.");
      }
      const cur = await currency();
      let budgetNote: string | null = null;
      let dailyBudget: number | null = null;
      if (type === "anuncio") budgetNote = "anúncios não têm orçamento próprio";
      else if (o.daily_budget) dailyBudget = Number(o.daily_budget) / metaOffset(cur);
      else if (o.lifetime_budget) budgetNote = "usa orçamento vitalício, não diário";
      else budgetNote = "não tem orçamento diário neste nível (pode estar no nível da campanha ou do conjunto)";
      return { type, id: o.id, name: o.name, status: o.status, dailyBudget, budgetNote, currency: cur };
    },
    async setStatus(state, status) {
      await call("POST", state.id, { status });
    },
    async setDailyBudget(state, amount) {
      const minor = Math.round(amount * metaOffset(state.currency));
      await call("POST", state.id, { daily_budget: String(minor) });
    },
  };
}

// ---- Google Ads ----

interface GoogleErrBody {
  error?: { message?: string; details?: { errors?: { errorCode?: Record<string, string>; message?: string }[] }[] };
}
function googleMessage(status: number, body: unknown): string {
  const b = (Array.isArray(body) ? body[0] : body) as GoogleErrBody | undefined;
  const first = b?.error?.details?.[0]?.errors?.[0];
  const code = first?.errorCode ? Object.values(first.errorCode)[0] : undefined;
  if (code === "USER_PERMISSION_DENIED") return "Sem acesso a esta conta: verifique se ela está vinculada ao MCC da Oxford conectado.";
  if (code === "DEVELOPER_TOKEN_NOT_APPROVED") return "Developer token do Google Ads ainda em modo de teste — solicite o acesso Básico no Centro de API.";
  if (code === "RESOURCE_EXHAUSTED" || status === 429) return "Limite de chamadas do Google Ads atingido — tente de novo em alguns minutos.";
  return `Google Ads API: ${first?.message || b?.error?.message || `HTTP ${status}`}`;
}

export async function googleAdapter(accountExternalId: string, rawCredential: string): Promise<Adapter> {
  const customerId = normalizeCustomerId(accountExternalId);
  if (!customerId) throw new AdsApiError("Customer ID do Google Ads inválido.");
  const cred = parseGoogleCredential(rawCredential);
  const devToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  if (!devToken) throw new AdsApiError("GOOGLE_ADS_DEVELOPER_TOKEN não configurada no ambiente.");
  const accessToken = await exchangeRefreshToken(cred.refreshToken);
  const login = normalizeCustomerId(cred.loginCustomerId || process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    "developer-token": devToken,
    "Content-Type": "application/json",
    ...(login ? { "login-customer-id": login } : {}),
  };

  async function post(path: string, body: unknown): Promise<unknown> {
    await throttle("google_ads");
    let res: Response;
    try {
      res = await fetch(`${GOOGLE}/customers/${customerId}/${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new AdsApiError("O Google Ads não respondeu a tempo.");
    }
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new AdsApiError(googleMessage(res.status, json));
    return json;
  }
  // Só ids numéricos entram no GAQL (validados antes); nunca texto livre.
  // Resposta da API sem esquema fixo: lida campo a campo logo abaixo.
  /* eslint-disable @typescript-eslint/no-explicit-any */
  async function gaql(query: string): Promise<Record<string, any>[]> {
    // A API do Google Ads não aceita `pageSize` (erro "Setting the page size is not supported").
    const json = (await post("googleAds:search", { query })) as { results?: Record<string, any>[] };
    /* eslint-enable @typescript-eslint/no-explicit-any */
    return json.results ?? [];
  }
  const sel = (id: string) => {
    if (!/^[0-9~]+$/.test(id)) throw new AdsApiError("Identificador inválido.");
  };

  async function currencyOf(): Promise<string> {
    const r = await gaql("SELECT customer.currency_code FROM customer LIMIT 1");
    return r[0]?.customer?.currencyCode || "BRL";
  }
  const toStatus = (s?: string) => (s === "ENABLED" ? "ACTIVE" : (s ?? "UNKNOWN"));

  return {
    platform: "google_ads",
    accountId: customerId,
    async list(type, { parentId, limit }) {
      const lim = Math.min(Math.max(1, Math.floor(limit)), 200);
      if (parentId) sel(parentId);
      if (type === "campanha") {
        const r = await gaql(
          `SELECT campaign.id, campaign.name, campaign.status, campaign_budget.amount_micros, campaign_budget.explicitly_shared FROM campaign WHERE campaign.status != 'REMOVED' ORDER BY campaign.id LIMIT ${lim}`,
        );
        return r.map((o) => ({
          id: String(o.campaign.id),
          name: o.campaign.name,
          status: toStatus(o.campaign.status),
          dailyBudget: o.campaignBudget?.explicitlyShared ? null : o.campaignBudget?.amountMicros ? Number(o.campaignBudget.amountMicros) / 1e6 : null,
        }));
      }
      if (type === "conjunto") {
        const where = parentId ? ` AND campaign.id = ${parentId}` : "";
        const r = await gaql(
          `SELECT ad_group.id, ad_group.name, ad_group.status, campaign.id FROM ad_group WHERE ad_group.status != 'REMOVED'${where} ORDER BY ad_group.id LIMIT ${lim}`,
        );
        return r.map((o) => ({ id: String(o.adGroup.id), name: o.adGroup.name, status: toStatus(o.adGroup.status), dailyBudget: null, parentId: String(o.campaign.id) }));
      }
      const where = parentId ? ` AND ad_group.id = ${parentId}` : "";
      const r = await gaql(
        `SELECT ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.status, ad_group.id FROM ad_group_ad WHERE ad_group_ad.status != 'REMOVED'${where} ORDER BY ad_group_ad.ad.id LIMIT ${lim}`,
      );
      return r.map((o) => ({
        id: `${o.adGroup.id}~${o.adGroupAd.ad.id}`,
        name: o.adGroupAd.ad.name || `Anúncio ${o.adGroupAd.ad.id}`,
        status: toStatus(o.adGroupAd.status),
        dailyBudget: null,
        parentId: String(o.adGroup.id),
      }));
    },
    async getState(type, id) {
      sel(id);
      const currency = await currencyOf();
      if (type === "campanha") {
        const r = await gaql(
          `SELECT campaign.id, campaign.name, campaign.status, campaign_budget.id, campaign_budget.amount_micros, campaign_budget.explicitly_shared FROM campaign WHERE campaign.id = ${id}`,
        );
        const o = r[0];
        if (!o) throw new AdsApiError("Campanha não encontrada nesta conta.");
        let budgetNote: string | null = null;
        let dailyBudget: number | null = null;
        if (o.campaignBudget?.explicitlyShared) budgetNote = "usa orçamento COMPARTILHADO entre campanhas (não alterável por agente)";
        else if (o.campaignBudget?.amountMicros) dailyBudget = Number(o.campaignBudget.amountMicros) / 1e6;
        else budgetNote = "sem orçamento diário";
        return { type, id: String(o.campaign.id), name: o.campaign.name, status: toStatus(o.campaign.status), dailyBudget, budgetNote, currency };
      }
      if (type === "conjunto") {
        const r = await gaql(`SELECT ad_group.id, ad_group.name, ad_group.status FROM ad_group WHERE ad_group.id = ${id}`);
        const o = r[0];
        if (!o) throw new AdsApiError("Grupo de anúncios não encontrado nesta conta.");
        return { type, id, name: o.adGroup.name, status: toStatus(o.adGroup.status), dailyBudget: null, budgetNote: "grupos de anúncios não têm orçamento próprio", currency };
      }
      const [ag, ad] = id.split("~");
      const r = await gaql(
        `SELECT ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.status FROM ad_group_ad WHERE ad_group.id = ${ag} AND ad_group_ad.ad.id = ${ad}`,
      );
      const o = r[0];
      if (!o) throw new AdsApiError("Anúncio não encontrado nesta conta.");
      return { type, id, name: o.adGroupAd.ad.name || `Anúncio ${ad}`, status: toStatus(o.adGroupAd.status), dailyBudget: null, budgetNote: "anúncios não têm orçamento próprio", currency };
    },
    async setStatus(state, status) {
      const google = status === "ACTIVE" ? "ENABLED" : "PAUSED";
      const resource =
        state.type === "campanha" ? ["campaigns", `customers/${customerId}/campaigns/${state.id}`]
        : state.type === "conjunto" ? ["adGroups", `customers/${customerId}/adGroups/${state.id}`]
        : ["adGroupAds", `customers/${customerId}/adGroupAds/${state.id}`];
      await post(`${resource[0]}:mutate`, {
        operations: [{ updateMask: "status", update: { resourceName: resource[1], status: google } }],
      });
    },
    async setDailyBudget(state, amount) {
      if (state.type !== "campanha") throw new AdsApiError("No Google, o orçamento é da campanha.");
      sel(state.id);
      const r = await gaql(`SELECT campaign_budget.id, campaign_budget.explicitly_shared FROM campaign WHERE campaign.id = ${state.id}`);
      const b = r[0]?.campaignBudget;
      if (!b?.id) throw new AdsApiError("Orçamento da campanha não encontrado.");
      if (b.explicitlyShared) throw new AdsApiError("Orçamento compartilhado entre campanhas: não alterável por agente.");
      await post("campaignBudgets:mutate", {
        operations: [
          {
            updateMask: "amountMicros",
            update: { resourceName: `customers/${customerId}/campaignBudgets/${b.id}`, amountMicros: String(Math.round(amount * 1e6)) },
          },
        ],
      });
    },
  };
}
