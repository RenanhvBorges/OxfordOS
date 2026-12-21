import { db } from "@/db";

/**
 * Acesso de SISTEMA ao banco: sem organização definida.
 *
 * Uso restrito a operações que, por natureza, acontecem antes de se saber a
 * organização ou atravessam todas elas:
 * - autenticação (Better Auth: users, sessions, accounts, verifications);
 * - resolver um token (convite, magic link e sessão do portal, loja Shopify
 *   por domínio) para descobrir a organização dono;
 * - filiação (`organization_members`) e catálogo global (`permissions`);
 * - laços de cron/agendador que percorrem as organizações.
 *
 * Todo o resto usa `withTenant` (`./tenant`). Hoje é a mesma conexão; no
 * sub-PR 2c (RLS) este módulo passa a usar o caminho que ignora o RLS
 * (função SECURITY DEFINER ou papel próprio — a confirmar no ensaio do Neon).
 */
export const systemDb = db;
