import type {
  AdsProvider,
  FetchParams,
  CampaignMetrics,
  AdAccount,
  Period,
  DailyPoint,
} from "./types";
import { sumCampaigns, fillDailyGaps, AdsApiError } from "./types";
import { GOOGLE_CATEGORY_STD } from "./events";

/**
 * Google Ads API — métricas por campanha via GAQL (searchStream), leitura.
 *
 * Env (nível app, obrigatórias):
 *  - GOOGLE_ADS_DEVELOPER_TOKEN (Centro de API da conta MCC da Oxford)
 *  - GOOGLE_ADS_CLIENT_ID / GOOGLE_ADS_CLIENT_SECRET (cliente OAuth "Web" no
 *    Google Cloud, com o redirect /api/integracoes/google/callback)
 * Opcionais: GOOGLE_ADS_API_VERSION (padrão v25), GOOGLE_ADS_LOGIN_CUSTOMER_ID.
 *
 * Credencial: refresh token OAuth (escopo adwords) de quem administra o MCC.
 * É obtido pelo botão "Conectar Google Ads" em Administração → Integrações e
 * guardado cifrado junto com o ID do MCC (login-customer-id).
 *
 * Doc: POST /{versão}/customers/{customerId}/googleAds:searchStream
 */
const API_VERSION = process.env.GOOGLE_ADS_API_VERSION || "v25";
const BASE = `https://googleads.googleapis.com/${API_VERSION}`;
export const GOOGLE_ADS_SCOPE = "https://www.googleapis.com/auth/adwords";

/** Credencial do Google: refresh token + MCC usado como login-customer-id. */
export interface GoogleCredential {
  refreshToken: string;
  loginCustomerId?: string | null;
}

/**
 * Aceita tanto o formato JSON (conexão OAuth da Oxford) quanto um refresh
 * token puro (credencial própria de uma integração).
 */
export function parseGoogleCredential(raw: string): GoogleCredential {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed) as GoogleCredential;
    return parsed;
  }
  return { refreshToken: trimmed };
}

export function serializeGoogleCredential(c: GoogleCredential): string {
  return JSON.stringify(c);
}

export function normalizeCustomerId(id: string | null | undefined): string {
  return (id ?? "").replace(/\D/g, "");
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new AdsApiError(`${name} não configurada no ambiente.`);
  return v;
}

export async function exchangeRefreshToken(refreshToken: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: requireEnv("GOOGLE_ADS_CLIENT_ID"),
      client_secret: requireEnv("GOOGLE_ADS_CLIENT_SECRET"),
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    error?: string;
  };
  if (!res.ok || !json.access_token) {
    if (json.error === "invalid_grant") {
      throw new AdsApiError(
        "Conexão com o Google expirou ou foi revogada — reconecte em Administração → Integrações.",
      );
    }
    throw new AdsApiError(`OAuth Google: ${json.error ?? res.status}`);
  }
  return json.access_token;
}

const DURING: Record<Period, string> = {
  today: "TODAY",
  last_7d: "LAST_7_DAYS",
  last_30d: "LAST_30_DAYS",
  this_month: "THIS_MONTH",
  last_month: "LAST_MONTH",
};

/** Cláusula de data do GAQL: período pré-definido ou intervalo personalizado. */
function dateClause(period: FetchParams["period"]): string {
  if (typeof period === "string") return `segments.date DURING ${DURING[period]}`;
  // Datas entram direto no GAQL: só aceita o formato exato yyyy-MM-dd.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(period.since) || !/^\d{4}-\d{2}-\d{2}$/.test(period.until)) {
    throw new AdsApiError("Intervalo de datas inválido.");
  }
  return `segments.date BETWEEN '${period.since}' AND '${period.until}'`;
}

interface GoogleErrorDetail {
  errors?: { errorCode?: Record<string, string>; message?: string }[];
}
interface GoogleErrorBody {
  error?: { code?: number; message?: string; status?: string; details?: GoogleErrorDetail[] };
}

/** Traduz o erro da Google Ads API para uma mensagem acionável. */
function describeError(status: number, body: unknown): string {
  const err = (Array.isArray(body) ? body[0] : body) as GoogleErrorBody | undefined;
  const first = err?.error?.details?.[0]?.errors?.[0];
  const codeValue = first?.errorCode ? Object.values(first.errorCode)[0] : undefined;
  switch (codeValue) {
    case "USER_PERMISSION_DENIED":
      return "Sem acesso a esta conta: verifique se ela está vinculada ao MCC da Oxford conectado.";
    case "DEVELOPER_TOKEN_NOT_APPROVED":
    case "DEVELOPER_TOKEN_PROHIBITED":
      return "Developer token do Google Ads ainda em modo de teste — solicite o acesso Básico no Centro de API.";
    case "CUSTOMER_NOT_ENABLED":
      return "Conta do Google Ads desativada ou ainda não configurada.";
    case "CUSTOMER_NOT_FOUND":
    case "INVALID_CUSTOMER_ID":
      return "Customer ID do Google Ads inválido.";
  }
  const msg = first?.message || err?.error?.message || `HTTP ${status}`;
  return `Google Ads API: ${msg}`;
}

interface GoogleRow {
  customer?: { id?: string; descriptiveName?: string; currencyCode?: string; manager?: boolean };
  customerClient?: {
    id?: string;
    descriptiveName?: string;
    currencyCode?: string;
    manager?: boolean;
  };
  campaign?: { id?: string; name?: string };
  segments?: {
    date?: string;
    conversionAction?: string;
    conversionActionName?: string;
    conversionActionCategory?: string;
  };
  metrics?: {
    costMicros?: string;
    impressions?: string;
    clicks?: string;
    conversions?: number;
    conversionsValue?: number;
    allConversions?: number;
    allConversionsValue?: number;
  };
}

export interface EventMaps {
  events: Record<string, number>;
  eventValues: Record<string, number>;
}

/**
 * Agrega as linhas por ação de conversão (campanha × dia × ação) em eventos:
 *   - "gads.<id>": cada ação de conversão, com TODAS as conversões dela
 *     (all_conversions) — inclui as secundárias, como carrinho e visitas.
 *   - "std.<evento>": por categoria da ação. Se alguma ação da categoria é
 *     primária (entra na coluna "Conversões"), contam só as primárias — evita
 *     somar a mesma compra vinda da tag do Google e do GA4. Sem nenhuma
 *     primária, contam todas as ações da categoria.
 */
export function aggregateConversionRows(rows: GoogleRow[]) {
  const actionId = (r: GoogleRow) => r.segments?.conversionAction?.split("/").pop() ?? "";
  const stdOf = (r: GoogleRow) =>
    GOOGLE_CATEGORY_STD[r.segments?.conversionActionCategory ?? ""] as string | undefined;

  // Ações primárias no período (tiveram "conversions" > 0) e eventos padronizados que têm alguma.
  const primaryActions = new Set<string>();
  for (const r of rows) if (Number(r.metrics?.conversions || 0) > 0) primaryActions.add(actionId(r));
  const stdWithPrimary = new Set<string>();
  for (const r of rows) {
    const std = stdOf(r);
    if (std && primaryActions.has(actionId(r))) stdWithPrimary.add(std);
  }

  const byCampaign = new Map<string, EventMaps>();
  const byDate = new Map<string, EventMaps>();
  const labels: Record<string, string> = {};
  const add = (map: Map<string, EventMaps>, k: string, key: string, n: number, v: number) => {
    if (!k) return;
    const cur = map.get(k) ?? { events: {}, eventValues: {} };
    cur.events[key] = (cur.events[key] ?? 0) + n;
    cur.eventValues[key] = (cur.eventValues[key] ?? 0) + v;
    map.set(k, cur);
  };

  for (const r of rows) {
    const id = actionId(r);
    if (!id) continue;
    const raw = `gads.${id}`;
    labels[raw] = r.segments?.conversionActionName || `Conversão ${id}`;
    const all = Number(r.metrics?.allConversions || 0);
    const allValue = Number(r.metrics?.allConversionsValue || 0);
    const campaign = r.campaign?.id ?? "";
    const date = r.segments?.date ?? "";
    for (const [map, k] of [[byCampaign, campaign], [byDate, date]] as const) {
      add(map, k, raw, all, allValue);
    }

    const std = stdOf(r);
    if (!std) continue;
    const onlyPrimary = stdWithPrimary.has(std);
    if (onlyPrimary && !primaryActions.has(id)) continue;
    const n = onlyPrimary ? Number(r.metrics?.conversions || 0) : all;
    const v = onlyPrimary ? Number(r.metrics?.conversionsValue || 0) : allValue;
    for (const [map, k] of [[byCampaign, campaign], [byDate, date]] as const) {
      add(map, k, `std.${std}`, n, v);
    }
  }
  return { byCampaign, byDate, labels };
}

async function search(
  customerId: string,
  query: string,
  accessToken: string,
  loginCustomerId?: string | null,
): Promise<GoogleRow[]> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    "developer-token": requireEnv("GOOGLE_ADS_DEVELOPER_TOKEN"),
    "Content-Type": "application/json",
  };
  const login = normalizeCustomerId(
    loginCustomerId || process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID,
  );
  if (login) headers["login-customer-id"] = login;

  const res = await fetch(`${BASE}/customers/${customerId}/googleAds:searchStream`, {
    method: "POST",
    headers,
    body: JSON.stringify({ query }),
    cache: "no-store",
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new AdsApiError(describeError(res.status, body));
  // searchStream retorna um array de lotes { results: [...] }.
  const batches = (body ?? []) as { results?: GoogleRow[] }[];
  return batches.flatMap((b) => b.results ?? []);
}

export const googleAdsProvider: AdsProvider = {
  platform: "google_ads",
  async fetchMetrics({ externalAccountId, credential, period }: FetchParams) {
    if (!credential) {
      throw new AdsApiError(
        "Google Ads não conectado — conecte em Administração → Integrações.",
      );
    }
    const cred = parseGoogleCredential(credential);
    const customerId = normalizeCustomerId(externalAccountId);
    if (!customerId) throw new AdsApiError("Customer ID do Google Ads inválido.");
    const accessToken = await exchangeRefreshToken(cred.refreshToken);

    const rows = await search(
      customerId,
      `SELECT customer.currency_code, campaign.id, campaign.name,
              metrics.cost_micros, metrics.impressions, metrics.clicks,
              metrics.conversions, metrics.conversions_value
       FROM campaign
       WHERE ${dateClause(period)}`,
      accessToken,
      cred.loginCustomerId,
    );

    let currency = rows[0]?.customer?.currencyCode;
    if (!currency) {
      const info = await search(
        customerId,
        "SELECT customer.currency_code FROM customer",
        accessToken,
        cred.loginCustomerId,
      );
      currency = info[0]?.customer?.currencyCode || "BRL";
    }

    // Eventos por ação de conversão (consulta separada: segmentar por ação
    // não aceita custo/impressões). Falha aqui não derruba a coleta.
    let conv: ReturnType<typeof aggregateConversionRows> | null = null;
    let eventsError: string | undefined;
    try {
      conv = aggregateConversionRows(
        await search(
          customerId,
          `SELECT campaign.id, segments.date, segments.conversion_action,
                  segments.conversion_action_name, segments.conversion_action_category,
                  metrics.conversions, metrics.conversions_value,
                  metrics.all_conversions, metrics.all_conversions_value
           FROM campaign
           WHERE ${dateClause(period)}`,
          accessToken,
          cred.loginCustomerId,
        ),
      );
    } catch (err) {
      eventsError = err instanceof Error ? err.message : String(err);
    }
    const eventFields = (ev: EventMaps | undefined) =>
      conv
        ? {
            events: ev?.events ?? {},
            eventValues: ev?.eventValues ?? {},
            purchases: ev?.events["std.purchase"] ?? 0,
            leads: ev?.events["std.lead"] ?? 0,
          }
        : {};

    const campaigns: CampaignMetrics[] = rows
      .map((r) => ({
        campaignId: r.campaign?.id || "",
        campaignName: r.campaign?.name || "(sem nome)",
        spend: Number(r.metrics?.costMicros || 0) / 1_000_000,
        impressions: Number(r.metrics?.impressions || 0),
        clicks: Number(r.metrics?.clicks || 0),
        conversions: Number(r.metrics?.conversions || 0),
        revenue: Number(r.metrics?.conversionsValue || 0),
        ...eventFields(conv?.byCampaign.get(r.campaign?.id ?? "")),
      }))
      // Campanhas sem nenhuma entrega no período só poluem a tabela.
      .filter((c) => c.spend > 0 || c.impressions > 0 || c.conversions > 0);

    // Série diária do mesmo período (base dos gráficos). Falha aqui não
    // derruba a coleta: os totais e as campanhas continuam valendo.
    let daily: DailyPoint[] | undefined;
    let dailyError: string | undefined;
    try {
      const dayRows = await search(
        customerId,
        `SELECT segments.date, metrics.cost_micros, metrics.impressions,
                metrics.clicks, metrics.conversions, metrics.conversions_value
         FROM customer
         WHERE ${dateClause(period)}
         ORDER BY segments.date`,
        accessToken,
        cred.loginCustomerId,
      );
      daily = fillDailyGaps(
        dayRows
          .filter((r) => r.segments?.date)
          .map((r) => ({
            date: r.segments!.date!,
            spend: Number(r.metrics?.costMicros || 0) / 1_000_000,
            impressions: Number(r.metrics?.impressions || 0),
            clicks: Number(r.metrics?.clicks || 0),
            conversions: Number(r.metrics?.conversions || 0),
            revenue: Number(r.metrics?.conversionsValue || 0),
            ...eventFields(conv?.byDate.get(r.segments!.date!)),
          })),
      );
    } catch (err) {
      dailyError = err instanceof Error ? err.message : String(err);
    }

    return {
      ...sumCampaigns(campaigns, currency),
      daily,
      dailyError,
      eventLabels: conv?.labels,
      eventsError,
      source: "live",
    };
  },
};

/**
 * Contas acessíveis pela credencial. Com MCC: as contas-cliente (não
 * gerenciadoras) da hierarquia. Sem MCC: as contas diretamente acessíveis.
 */
export async function listGoogleAdAccounts(credential: string): Promise<AdAccount[]> {
  const cred = parseGoogleCredential(credential);
  const accessToken = await exchangeRefreshToken(cred.refreshToken);
  const mcc = normalizeCustomerId(
    cred.loginCustomerId || process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID,
  );

  if (mcc) {
    const rows = await search(
      mcc,
      `SELECT customer_client.id, customer_client.descriptive_name,
              customer_client.currency_code, customer_client.manager
       FROM customer_client
       WHERE customer_client.status = 'ENABLED'`,
      accessToken,
      mcc,
    );
    return rows
      .map((r) => r.customerClient)
      .filter((c): c is NonNullable<GoogleRow["customerClient"]> =>
        Boolean(c?.id && !c.manager),
      )
      .map((c) => ({
        id: c.id!,
        name: c.descriptiveName || c.id!,
        currency: c.currencyCode,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }

  const res = await fetch(`${BASE}/customers:listAccessibleCustomers`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "developer-token": requireEnv("GOOGLE_ADS_DEVELOPER_TOKEN"),
    },
    cache: "no-store",
  });
  const body = (await res.json().catch(() => null)) as { resourceNames?: string[] } | null;
  if (!res.ok) throw new AdsApiError(describeError(res.status, body));
  const ids = (body?.resourceNames ?? []).map((n) => n.split("/")[1]).slice(0, 50);

  const accounts = await Promise.all(
    ids.map(async (id): Promise<AdAccount | null> => {
      try {
        const [row] = await search(
          id,
          "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.manager FROM customer",
          accessToken,
          id,
        );
        if (!row?.customer || row.customer.manager) return null;
        return {
          id,
          name: row.customer.descriptiveName || id,
          currency: row.customer.currencyCode,
        };
      } catch {
        return null;
      }
    }),
  );
  return accounts
    .filter((a): a is AdAccount => a !== null)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

/** Contas gerenciadoras (MCC) acessíveis — para escolher o login-customer-id. */
export async function listGoogleManagerAccounts(refreshToken: string): Promise<AdAccount[]> {
  const accessToken = await exchangeRefreshToken(refreshToken);
  const res = await fetch(`${BASE}/customers:listAccessibleCustomers`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "developer-token": requireEnv("GOOGLE_ADS_DEVELOPER_TOKEN"),
    },
    cache: "no-store",
  });
  const body = (await res.json().catch(() => null)) as { resourceNames?: string[] } | null;
  if (!res.ok) throw new AdsApiError(describeError(res.status, body));
  const ids = (body?.resourceNames ?? []).map((n) => n.split("/")[1]).slice(0, 50);
  const managers = await Promise.all(
    ids.map(async (id) => {
      try {
        const [row] = await search(
          id,
          "SELECT customer.descriptive_name, customer.manager FROM customer",
          accessToken,
          id,
        );
        return row?.customer?.manager
          ? { id, name: row.customer.descriptiveName || id }
          : null;
      } catch {
        return null;
      }
    }),
  );
  return managers.filter((m): m is AdAccount => m !== null);
}
