import "server-only";
import { headers } from "next/headers";
import { getAppUrl } from "./app-url";

/**
 * Origem (protocolo + domínio) que a pessoa está usando agora, lida da
 * requisição. Links gerados pelo app (ex: acesso ao portal) usam isto em vez
 * de APP_URL: uma variável fixa fica velha quando o deploy muda e o link cai
 * em "404 DEPLOYMENT_NOT_FOUND" na Vercel. Fora de uma requisição (ou sem
 * cabeçalho de host), volta para getAppUrl().
 */
export async function getRequestOrigin(): Promise<string> {
  try {
    const h = await headers();
    const host = (h.get("x-forwarded-host") ?? h.get("host"))?.split(",")[0].trim();
    if (!host) return getAppUrl();
    const proto =
      h.get("x-forwarded-proto")?.split(",")[0].trim() ??
      (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
    return `${proto}://${host}`;
  } catch {
    return getAppUrl();
  }
}
