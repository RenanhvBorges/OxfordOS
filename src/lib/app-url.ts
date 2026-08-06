import "server-only";

/**
 * URL canônica da aplicação (server-side). Usa APP_URL se definida
 * explicitamente (ex: domínio próprio); senão cai para as env vars que a
 * própria Vercel injeta automaticamente a cada deploy
 * (VERCEL_PROJECT_PRODUCTION_URL / VERCEL_URL) — assim não depende de manter
 * uma URL manual em sync a cada novo preview/deploy.
 */
export function getAppUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

/**
 * Origens confiáveis para o Better Auth (proteção CSRF/origin-check): a URL
 * canônica, mais a URL exata do deploy atual e a do domínio de produção,
 * ambas injetadas pela Vercel — cobre o caso de preview URLs que mudam a
 * cada push sem precisar reconfigurar nada manualmente.
 */
export function getTrustedOrigins(): string[] {
  const origins = new Set<string>([getAppUrl()]);
  if (process.env.VERCEL_URL) origins.add(`https://${process.env.VERCEL_URL}`);
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    origins.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }
  return [...origins];
}
