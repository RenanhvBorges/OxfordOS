import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getCurrentUser, can } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import { getShopifyAppCredentials } from "@/lib/shopify/app-credentials";
import {
  SHOPIFY_COOKIE_PATH,
  SHOPIFY_OAUTH_COOKIE,
  normalizeShopDomain,
  shopifyAuthUrl,
} from "@/lib/shopify/oauth";
import { findShopOwner } from "@/lib/shopify/store";

// Inicia a conexão OAuth de uma loja Shopify com um cliente do OxfordOS.
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", origin));

  const clientId = request.nextUrl.searchParams.get("clientId") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return NextResponse.redirect(new URL("/clientes", origin));
  const back = (status: string) =>
    NextResponse.redirect(new URL(`/clientes/${clientId}?shopify=${status}`, origin));

  if (!(can(user, "clientes.gerenciar_integracoes") || user.isAdmin)) return back("permissao");
  if (!(await canAccessClient(user, clientId))) {
    return NextResponse.redirect(new URL("/clientes", origin));
  }

  const shop = normalizeShopDomain(request.nextUrl.searchParams.get("shop"));
  if (!shop) return back("loja");

  const creds = await getShopifyAppCredentials();
  if (!creds) return back("env");
  if (await findShopOwner(shop, clientId)) return back("em_uso");

  const state = randomBytes(24).toString("hex");
  const res = NextResponse.redirect(
    shopifyAuthUrl({ shop, clientId: creds.clientId, origin, state }),
  );
  res.cookies.set(SHOPIFY_OAUTH_COOKIE, JSON.stringify({ state, clientId, shop }), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: SHOPIFY_COOKIE_PATH,
    maxAge: 10 * 60,
  });
  return res;
}
