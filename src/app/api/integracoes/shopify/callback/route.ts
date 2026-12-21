import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, can } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import { getShopifyAppCredentials } from "@/lib/shopify/app-credentials";
import {
  SHOPIFY_COOKIE_PATH,
  SHOPIFY_OAUTH_COOKIE,
  SHOPIFY_SCOPES,
  exchangeShopifyCode,
  normalizeShopDomain,
  shopifyWebhookUri,
  verifyOAuthHmac,
} from "@/lib/shopify/oauth";
import { registerUninstallWebhook } from "@/lib/shopify/client";
import { findShopOwner, saveShopifyStore } from "@/lib/shopify/store";
import { syncIntegration } from "@/lib/metrics-service";

// Retorno da autorização na Shopify: guarda o token cifrado e faz a 1ª coleta.
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;

  let cookie: { state?: string; clientId?: string; shop?: string } = {};
  try {
    cookie = JSON.parse(request.cookies.get(SHOPIFY_OAUTH_COOKIE)?.value ?? "{}");
  } catch {
    // cookie inválido: tratado abaixo como sessão expirada
  }
  const clientId = cookie.clientId ?? "";
  const back = (status: string) => {
    const target = clientId ? `/clientes/${clientId}?shopify=${status}` : "/clientes";
    const res = NextResponse.redirect(new URL(target, origin));
    res.cookies.delete({ name: SHOPIFY_OAUTH_COOKIE, path: SHOPIFY_COOKIE_PATH });
    return res;
  };

  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", origin));

  const params = request.nextUrl.searchParams;
  if (!cookie.state || !clientId || params.get("state") !== cookie.state) return back("estado");
  if (params.get("error")) return back("negado");

  const creds = await getShopifyAppCredentials();
  if (!creds) return back("env");
  // Autenticidade do redirecionamento (assinado pela Shopify) e loja esperada.
  if (!verifyOAuthHmac(params, creds.clientSecret)) return back("estado");
  const shop = normalizeShopDomain(params.get("shop"));
  if (!shop || shop !== cookie.shop) return back("estado");
  const code = params.get("code");
  if (!code) return back("erro");

  if (!(can(user, "clientes.gerenciar_integracoes") || user.isAdmin)) return back("permissao");
  if (!(await canAccessClient(user, clientId))) return back("permissao");
  if (await findShopOwner(shop, clientId)) return back("em_uso");

  try {
    const { accessToken, scope } = await exchangeShopifyCode({
      shop,
      clientId: creds.clientId,
      clientSecret: creds.clientSecret,
      code,
    });
    const granted = scope.split(",").map((s) => s.trim());
    if (!SHOPIFY_SCOPES.split(",").every((s) => granted.includes(s))) return back("escopo");

    const integrationId = await saveShopifyStore({
      organizationId: user.organizationId,
      clientId,
      shop,
      accessToken,
    });
    await registerUninstallWebhook(shop, accessToken, shopifyWebhookUri(origin));

    const sync = await syncIntegration(user.organizationId, integrationId, { clientId });
    return back(sync.ok ? "ok" : "ok_sem_dados");
  } catch {
    return back("erro");
  }
}
