import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getCurrentUser } from "@/lib/session";
import { usesOxfordConnections } from "@/lib/ads/credentials";
import {
  GOOGLE_OAUTH_STATE_COOKIE,
  googleAuthUrl,
  missingGoogleEnv,
} from "@/lib/ads/google-oauth";

// Inicia a conexão OAuth com o Google Ads (só admin).
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  const origin = request.nextUrl.origin;
  // Conexão global da Oxford (até a Fase 5): só admin da Oxford.
  if (!user?.isAdmin || !usesOxfordConnections(user.organizationId)) {
    return NextResponse.redirect(new URL("/", origin));
  }

  if (missingGoogleEnv().length > 0) {
    return NextResponse.redirect(new URL("/admin/integracoes?google=env", origin));
  }

  const state = randomBytes(24).toString("hex");
  const res = NextResponse.redirect(googleAuthUrl(origin, state));
  res.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/integracoes/google",
    maxAge: 10 * 60,
  });
  return res;
}
