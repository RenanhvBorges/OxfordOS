/**
 * Arquivos que ainda importam `db` direto de "@/db" (acesso sem organização).
 *
 * Fase 2 (multi-tenant): cada sub-PR de refatoração troca esse acesso por
 * `withTenant` (lib/db/tenant.ts) ou `systemDb` (lib/db/system.ts) e REMOVE o
 * arquivo desta lista. Arquivo novo não entra aqui: a regra do ESLint barra.
 * Meta: lista vazia antes do sub-PR 2c (RLS).
 */
// Colchetes de rotas dinâmicas ([id]) escapados: a lista é lida como glob.
// Vazia desde o sub-PR 2b6: todo acesso ao banco passa por withTenant/tenantDb ou
// systemDb. Mantida (e a regra ativa) para que nenhum arquivo volte a importar `db`.
export const DB_LEGADO = [];
