import { NextRequest, NextResponse } from "next/server";
import { getShopifyAppCredentials } from "@/lib/shopify/app-credentials";
import { normalizeShopDomain, verifyWebhookHmac } from "@/lib/shopify/oauth";
import { markShopUninstalled, redactShop } from "@/lib/shopify/store";

/**
 * Webhooks da Shopify (rota pública — autenticada pela assinatura HMAC):
 *  - app/uninstalled: invalida o token da loja.
 *  - shop/redact: apaga os dados da loja (48h após a desinstalação).
 *  - customers/data_request, customers/redact: obrigatórios para apps
 *    públicos. O OxfordOS NÃO armazena dados pessoais de clientes da loja
 *    (só totais e UTMs agregados), então não há nada a exportar/apagar.
 */
export async function POST(request: NextRequest) {
  const creds = await getShopifyAppCredentials();
  if (!creds) return new NextResponse(null, { status: 401 });

  const raw = await request.text();
  const hmac = request.headers.get("x-shopify-hmac-sha256");
  if (!verifyWebhookHmac(raw, hmac, creds.clientSecret)) {
    return new NextResponse(null, { status: 401 });
  }

  const topic = request.headers.get("x-shopify-topic");
  const shop = normalizeShopDomain(request.headers.get("x-shopify-shop-domain"));

  if (shop) {
    if (topic === "app/uninstalled") await markShopUninstalled(shop);
    else if (topic === "shop/redact") await redactShop(shop);
  }
  return new NextResponse(null, { status: 200 });
}
