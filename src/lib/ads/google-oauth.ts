import { GOOGLE_ADS_SCOPE } from "./google";

/** Cookie que guarda o `state` do fluxo OAuth (proteção CSRF). */
export const GOOGLE_OAUTH_STATE_COOKIE = "oxford_google_oauth_state";

export function googleRedirectUri(origin: string): string {
  return `${origin}/api/integracoes/google/callback`;
}

export function googleAuthUrl(origin: string, state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_ADS_CLIENT_ID || "",
    redirect_uri: googleRedirectUri(origin),
    response_type: "code",
    scope: GOOGLE_ADS_SCOPE,
    // offline + consent: garante que o Google devolva o refresh token.
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

/** Troca o código de autorização pelo refresh token. */
export async function exchangeAuthCode(code: string, origin: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_ADS_CLIENT_ID || "",
      client_secret: process.env.GOOGLE_ADS_CLIENT_SECRET || "",
      redirect_uri: googleRedirectUri(origin),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as {
    refresh_token?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.refresh_token) {
    throw new Error(json.error_description || json.error || "Google não devolveu o refresh token.");
  }
  return json.refresh_token;
}

/** Variáveis de ambiente que faltam para o Google Ads funcionar. */
export function missingGoogleEnv(): string[] {
  return [
    "GOOGLE_ADS_DEVELOPER_TOKEN",
    "GOOGLE_ADS_CLIENT_ID",
    "GOOGLE_ADS_CLIENT_SECRET",
  ].filter((k) => !process.env[k]);
}
