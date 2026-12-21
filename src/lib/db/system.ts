import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Acesso de SISTEMA ao banco: sem organização definida.
 *
 * Uso restrito a operações que, por natureza, acontecem antes de se saber a
 * organização ou atravessam todas elas:
 * - autenticação (Better Auth: users, sessions, accounts, verifications);
 * - filiação (`organization_members`, `organizations`) e catálogo global
 *   (`permissions`);
 * - laços de cron/agendador que percorrem as organizações.
 *
 * Desde a 2c (RLS), `systemDb` só toca tabelas GLOBAIS (`GLOBAL_TABLES` em
 * schema.ts): nelas não há RLS. Tabela da organização lida por `systemDb`
 * volta vazia para o papel do app (`oxfordos_app`, a partir da 2d).
 *
 * Para descobrir de qual organização é um token ou domínio que chega sem
 * organização (portal, convite, Shopify), use as funções abaixo: chamam
 * funções SECURITY DEFINER da migração 0028, que devolvem só a organização
 * (e ids, na Shopify). Daí em diante, `withTenant(org, …)` com o filtro de
 * sempre. Todo o resto usa `withTenant` (`./tenant`).
 */
export const systemDb = db;

/** Linha única de `select fn(...) as org`. */
async function orgFrom(query: ReturnType<typeof sql>): Promise<string | null> {
  const rows = (await db.execute(query)) as unknown as { org: string | null }[];
  return rows[0]?.org ?? null;
}

/** Organização do contato do portal dono deste hash de link permanente. */
export function orgOfClientAccessToken(tokenHash: string): Promise<string | null> {
  return orgFrom(sql`select public.org_of_client_access_token(${tokenHash}) as org`);
}

/** Organização do link temporário (antigo) do portal. */
export function orgOfClientMagicLink(token: string): Promise<string | null> {
  return orgFrom(sql`select public.org_of_client_magic_link(${token}) as org`);
}

/** Organização da sessão do portal (token do cookie). */
export function orgOfClientSession(token: string): Promise<string | null> {
  return orgFrom(sql`select public.org_of_client_session(${token}) as org`);
}

/** Organização do convite de colaborador. */
export function orgOfInvitation(token: string): Promise<string | null> {
  return orgFrom(sql`select public.org_of_invitation(${token}) as org`);
}

/** Integrações Shopify com este domínio, em qualquer organização (OAuth e webhooks). */
export async function shopifyShopOwners(
  shop: string,
): Promise<{ organizationId: string; clientId: string; integrationId: string }[]> {
  const rows = (await db.execute(
    sql`select organization_id, client_id, integration_id from public.shopify_shop_owners(${shop})`,
  )) as unknown as { organization_id: string; client_id: string; integration_id: string }[];
  return rows.map((r) => ({
    organizationId: r.organization_id,
    clientId: r.client_id,
    integrationId: r.integration_id,
  }));
}
