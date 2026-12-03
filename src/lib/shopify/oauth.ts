import { createHmac, timingSafeEqual } from "crypto";
import { AdsApiError } from "@/lib/ads/types";

/** Só leitura de pedidos: o OxfordOS nunca escreve na loja. */
export const SHOPIFY_SCOPES = "read_orders";

/** Versão da Admin API (trimestral). Pode ser trocada por SHOPIFY_API_VERSION. */
export const SHOPIFY_API_VERSION = process.env.SHOPIFY_API_VERSION || "2026-07";

/** Cookie com o estado do fluxo OAuth (CSRF + cliente/loja de destino). */
export const SHOPIFY_OAUTH_COOKIE = "oxford_shopify_oauth";
export const SHOPIFY_COOKIE_PATH = "/api/integracoes/shopify";

export class ShopifyApiError extends AdsApiError {}

const SHOP_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

/**
 * Normaliza o que o usuário digitou para "loja.myshopify.com". Aceita
 * "loja", "loja.myshopify.com", URLs com https://, e o link do admin
 * (admin.shopify.com/store/loja). Retorna null se não for um domínio válido.
 */
export function normalizeShopDomain(input: string | null | undefined): string | null {
  let v = (input ?? "").trim().toLowerCase();
  if (!v) return null;
  v = v.replace(/^https?:\/\//, "");
  const admin = v.match(/^admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/);
  if (admin) return `${admin[1]}.myshopify.com`;
  v = v.split(/[/?#]/)[0];
  if (!v.includes(".")) v = `${v}.myshopify.com`;
  return SHOP_RE.test(v) ? v : null;
}

export function shopifyRedirectUri(origin: string): string {
  return `${origin}/api/integracoes/shopify/callback`;
}

export function shopifyWebhookUri(origin: string): string {
  return `${origin}/api/integracoes/shopify/webhooks`;
}

export function shopifyAuthUrl(params: {
  shop: string;
  clientId: string;
  origin: string;
  state: string;
}): string {
  const q = new URLSearchParams({
    client_id: params.clientId,
    scope: SHOPIFY_SCOPES,
    redirect_uri: shopifyRedirectUri(params.origin),
    state: params.state,
  });
  return `https://${params.shop}/admin/oauth/authorize?${q}`;
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * Valida o `hmac` que a Shopify anexa à URL de callback do OAuth: HMAC-SHA256
 * (hex) dos demais parâmetros, ordenados por nome, com o Client Secret.
 */
export function verifyOAuthHmac(searchParams: URLSearchParams, secret: string): boolean {
  const given = searchParams.get("hmac");
  if (!given) return false;
  const entries = [...searchParams.entries()]
    .filter(([k]) => k !== "hmac" && k !== "signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const encoded = new URLSearchParams(entries).toString();
  const raw = entries.map(([k, v]) => `${k}=${v}`).join("&");
  return [encoded, raw].some((msg) =>
    safeEqual(createHmac("sha256", secret).update(msg).digest("hex"), given),
  );
}

/** Valida o cabeçalho X-Shopify-Hmac-Sha256 (base64) do corpo bruto do webhook. */
export function verifyWebhookHmac(rawBody: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const digest = createHmac("sha256", secret).update(rawBody, "utf8").digest("base64");
  return safeEqual(digest, header);
}

/** Troca o código de autorização pelo token de acesso (offline) da loja. */
export async function exchangeShopifyCode(params: {
  shop: string;
  clientId: string;
  clientSecret: string;
  code: string;
}): Promise<{ accessToken: string; scope: string }> {
  const res = await fetch(`https://${params.shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: params.clientId,
      client_secret: params.clientSecret,
      code: params.code,
    }),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    throw new ShopifyApiError(
      json.error_description || json.error || `Shopify não devolveu o token (HTTP ${res.status}).`,
    );
  }
  return { accessToken: json.access_token, scope: json.scope ?? "" };
}
