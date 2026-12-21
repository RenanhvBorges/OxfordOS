import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { usesOxfordConnections } from "@/lib/ads/credentials";
import { GOOGLE_OAUTH_STATE_COOKIE, exchangeAuthCode } from "@/lib/ads/google-oauth";
import {
  listGoogleManagerAccounts,
  serializeGoogleCredential,
} from "@/lib/ads/google";
import { savePlatformCredential } from "@/lib/ads/credentials";

// Retorno do consentimento do Google: guarda o refresh token cifrado.
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const back = (status: string) => {
    const res = NextResponse.redirect(
      new URL(`/admin/integracoes?google=${status}`, origin),
    );
    res.cookies.delete({ name: GOOGLE_OAUTH_STATE_COOKIE, path: "/api/integracoes/google" });
    return res;
  };

  const user = await getCurrentUser();
  // Conexão global da Oxford (até a Fase 5): só admin da Oxford.
  if (!user?.isAdmin || !usesOxfordConnections(user.organizationId)) {
    return NextResponse.redirect(new URL("/", origin));
  }

  const params = request.nextUrl.searchParams;
  const state = params.get("state");
  const expected = request.cookies.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;
  if (!state || !expected || state !== expected) return back("estado");
  if (params.get("error")) return back("negado");

  const code = params.get("code");
  if (!code) return back("erro");

  try {
    const refreshToken = await exchangeAuthCode(code, origin);

    // Se a conta Google administra exatamente um MCC, já o define como
    // login-customer-id; senão o Admin escolhe na tela.
    let loginCustomerId: string | null = null;
    let label: string | null = null;
    try {
      const managers = await listGoogleManagerAccounts(refreshToken);
      if (managers.length === 1) {
        loginCustomerId = managers[0].id;
        label = `${managers[0].name} (MCC ${managers[0].id})`;
      }
    } catch {
      // Sem acesso à API ainda (ex: developer token pendente): segue sem MCC.
    }

    await savePlatformCredential({
      platform: "google_ads",
      credential: serializeGoogleCredential({ refreshToken, loginCustomerId }),
      accountLabel: label,
      updatedBy: user.id,
    });
    return back("ok");
  } catch {
    return back("erro");
  }
}
