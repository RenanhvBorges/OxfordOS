# ADR-0001 — Tenancy: banco único, `organization_id` e RLS

- **Status**: proposto (Fase 0) · **Decisão base**: D1
- **Contexto**: [00-diagnostico §2, §3, R3–R5](../00-diagnostico.md)

## Decisão

1. **Banco único**, coluna `organization_id uuid NOT NULL` em todas as 42 tabelas tenant, FK para `organizations(id)`, índice começando por `organization_id` nas consultas quentes.
2. **Duas camadas de isolamento**:
   - Aplicação: todo acesso passa por `withTenant(orgId, async (tx) => …)`, que abre transação e executa `select set_config('app.org_id', $1, true)` (equivale a `SET LOCAL`: vale só na transação).
   - Banco: RLS `ENABLE` + `FORCE` em toda tabela tenant, com política única:
     ```sql
     USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid)
     WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid)
     ```
     Sem `app.org_id` definido → `NULL` → nenhuma linha (falha fechada).
3. **Papéis de banco** (criados por SQL na migração, `NOLOGIN`; o operador ativa login e senha manualmente — runbook na Fase 2):
   - `dono` (atual): só migrações, via `DATABASE_URL_UNPOOLED`.
   - `oxfordos_app`: `NOBYPASSRLS`, não é dono das tabelas, só `GRANT` de DML. Usado pelo app via pooler.
   - **Acesso de sistema** (resolver token de portal, sessão de cliente, convite, loja Shopify por domínio, listar orgs no dispatcher): funções `SECURITY DEFINER` com `search_path` fixo, chamadas **apenas** de `src/lib/db/system.ts`. Alternativa, se a função não puder ignorar o RLS forçado: papel `oxfordos_system` com `BYPASSRLS` em conexão separada. **[a confirmar na Fase 2, em branch do Neon]**
4. **Filiação**: novas tabelas `organizations` e `organization_members (user_id, organization_id, is_admin, is_active, unique(user_id, organization_id))`. `users.is_admin/is_active` deixam de ser usados (contrair na Fase 2/7).
5. **Organização ativa**: guardada na sessão do Better Auth como campo adicional `active_organization_id` (`session.additionalFields`) **[a confirmar a API exata na versão 1.6.x]**. Toda leitura valida que o usuário é membro ativo da org ativa.
6. **Guardas**: regra de lint proibindo `import { db } from "@/db"` fora de `src/lib/db/`; teste de schema que falha se uma tabela tenant não tiver `organization_id`, RLS `ENABLE`+`FORCE` e a política; teste de isolamento (org A não lê/escreve dados da org B).

## Plugin `organization` do Better Auth — não adotar

O plugin oferece `organization`, `member` (papel como texto), `invitation`, papéis dinâmicos (`dynamicAccessControl`), times e `session.activeOrganizationId`. **Não adotamos** porque:
- duplicaria o RBAC próprio (`roles`, `role_permissions`, `user_roles`, `lib/rbac.ts`, `lib/scope.ts`), que é mais rico (cargos, áreas, heads, escopo por cliente);
- o fluxo de convite do plugin pressupõe envio de e-mail; o nosso convite é por link (D20 do planejamento);
- passaríamos a depender do schema do plugin para as tabelas centrais de tenancy, e as políticas RLS precisariam conviver com ele.
Usamos só o núcleo do Better Auth (usuários/sessões) + campo adicional na sessão. Reavaliar se o custo de manter filiação/convites próprios ficar alto.

## Por que não as alternativas

- **Schema por tenant / banco por tenant**: migrações N vezes, pooling por tenant, custo e complexidade incompatíveis com "simplicidade" (PRD §2). D1 já decidiu.
- **Só filtro na aplicação**: um `where` esquecido em 56 arquivos vaza dados. RLS é a rede de segurança.
- **`SET app.org_id` de sessão**: proibido. O pooler do Neon (PgBouncer em modo transação) não suporta `SET` de sessão; o valor vazaria para outra requisição na mesma conexão.

## Consequências

- Toda requisição abre uma transação curta (custo pequeno; medir na Fase 7).
- `drizzle-kit` 0.31 gera `ENABLE ROW LEVEL SECURITY` e políticas (`pgPolicy`), mas **não** `FORCE`, criação de papéis nem `GRANT` → esses vão em migração `--custom` revisada pelo `revisor-migracoes`.
- `users` continua global: listar usuários sempre via `organization_members` para não expor nomes/e-mails de outras orgs.

## Fontes

- Neon — pooling (PgBouncer modo transação; `SET` não suportado; usar `set_config(..., true)`): https://neon.com/docs/connect/connection-pooling
- Neon — papéis criados por Console/API/CLI herdam `neon_superuser` (com `BYPASSRLS`); criar por SQL para evitar: https://neon.com/docs/manage/roles
- PostgreSQL — RLS, `FORCE ROW LEVEL SECURITY`: https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- PostgreSQL — `set_config`: https://www.postgresql.org/docs/current/functions-admin.html
- Drizzle — RLS (`pgPolicy`, `pgRole().existing()`, `enableRLS`): https://orm.drizzle.team/docs/rls
- Better Auth — plugin organization: https://www.better-auth.com/docs/plugins/organization ; campos adicionais de sessão: https://www.better-auth.com/docs/concepts/database **[leitura integral a confirmar na implementação]**
