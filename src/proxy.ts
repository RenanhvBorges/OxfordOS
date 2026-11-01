import { NextRequest, NextResponse } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { CLIENT_COOKIE } from "@/lib/client-cookie";

/**
 * Gate de primeiro nível para os dois ambientes isolados (seção 9 do PRD):
 *  - Modo Cliente (/portal/*): exige o cookie de sessão de CLIENTE.
 *  - Modo Interno (todo o resto): exige o cookie de sessão de COLABORADOR.
 *
 * A validação forte (sessão real + permissões/escopo) acontece nos Server
 * Components/actions. Aqui só redirecionamos visitantes não autenticados,
 * mantendo os dois mundos estritamente separados.
 */
// /api/cron valida o próprio segredo (Bearer CRON_SECRET), sem cookie de sessão.
// Webhooks da Shopify: sem cookie de sessão; autenticados por HMAC na rota.
const INTERNAL_PUBLIC = [
  "/login",
  "/convite",
  "/api/cron",
  "/api/integracoes/shopify/webhooks",
];
const PORTAL_PUBLIC = ["/portal/login", "/portal/entrar"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ---- Modo Cliente ----
  if (pathname === "/portal" || pathname.startsWith("/portal/")) {
    if (PORTAL_PUBLIC.some((r) => pathname.startsWith(r))) {
      return NextResponse.next();
    }
    const hasClient = request.cookies.get(CLIENT_COOKIE);
    if (!hasClient) {
      return NextResponse.redirect(new URL("/portal/login", request.url));
    }
    return NextResponse.next();
  }

  // ---- Modo Interno ----
  const isPublic =
    INTERNAL_PUBLIC.some((r) => pathname.startsWith(r)) ||
    pathname.startsWith("/api/auth");
  if (isPublic) return NextResponse.next();

  const sessionCookie = getSessionCookie(request);
  if (!sessionCookie) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  // Aplica a tudo, exceto assets estáticos e a pasta public.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
