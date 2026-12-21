# Fase 2 — Multi-tenancy de dados

> Base: ADR-0001 (tenancy e RLS) e ADR-0003 (migração sem downtime), no PR da Fase 0. Entregue em sub-PRs; cada um vai para produção antes do próximo.

| Sub-PR | Conteúdo | Muda comportamento? |
|---|---|---|
| **2a — expandir** (este) | `organizations`, `organization_members`, org Oxford com id fixo, `organization_id` (default Oxford) + FK em 42 tabelas | Não |
| 2b — código | sessão com organização ativa, `withTenant`, `lib/db/system.ts`, refatorar os 56 arquivos, lint contra `db` cru, unicidades por org | Não para a Oxford |
| 2c — RLS | `ENABLE` + `FORCE` + políticas, papel `oxfordos_app`, testes de isolamento A×B | Não (app ainda conecta como dono) |
| 2d — troca de conexão | dono ativa o papel app e troca `DATABASE_URL` | É o passo de risco; rollback = voltar a variável |
| 2e — contrair | default de `organization_id` passa a exigir contexto (falha fechada) | Inserção sem organização passa a falhar |

## 2a — o que as migrações fazem

- `0024_organizacoes.sql`: cria `organizations` (slug único) e `organization_members` (PK usuário+org).
- `0025_org_oxford.sql` (SQL escrito à mão, gerado com `drizzle-kit generate --custom`):
  - `SET LOCAL lock_timeout = '10s'`: se uma tabela estiver travada, o build falha em vez de deixar o app esperando.
  - Insere a Oxford (`00000000-0000-0000-0000-000000000001`, slug `oxford`).
  - Copia todos os usuários para `organization_members` com o `is_admin`/`is_active` atuais.
  - Idempotente (`ON CONFLICT DO NOTHING`).
- `0026_organization_id.sql`: `ADD COLUMN organization_id uuid NOT NULL DEFAULT '<Oxford>'` e FK para `organizations` em 42 tabelas.
  - No PostgreSQL ≥ 11, default constante **não reescreve** a tabela e **não dispara** os triggers de imutabilidade (`approval_log`, `agent_action_log`).
  - O código atual não informa a coluna → o banco grava a Oxford.

As três rodam **na mesma transação** (o migrador do Drizzle agrupa as pendentes): ou entram todas, ou nenhuma.

## Testes

`tests/integration/organizacoes.test.ts` monta o banco como era antes (migrações 0000–0023), com dados (inclusive nos logs imutáveis), aplica as novas e confere: Oxford criada, membros copiados, toda linha com a Oxford, coluna NOT NULL + FK em toda tabela tenant, inserção "à moda antiga" vai para a Oxford, logs continuam imutáveis, reaplicar não muda nada.

## Pendências conhecidas (vão para 2b)

- Usuários criados depois do deploy da 2a **não** ganham linha em `organization_members` até a 2b (que passa a gravar a filiação e repete a cópia de forma idempotente). Nada lê essa tabela ainda.
- `roles.key` e `platform_credentials.platform` ainda são únicos globalmente.

## Ensaio recomendado antes do merge (dono)

1. Neon Console → projeto → **Branches** → *Create branch* a partir da branch de produção (nome: `ensaio-fase-2a`).
2. Copie a *connection string* (direta, sem `-pooler`) da branch nova.
3. Na sua máquina, no checkout deste PR: `DATABASE_URL="<string da branch>" npm run db:migrate`.
4. No SQL Editor do Neon, na branch de ensaio: `select count(*) from organization_members;` (deve ser o número de usuários) e `select count(*) from tasks where organization_id <> '00000000-0000-0000-0000-000000000001';` (deve ser 0).
5. Apague a branch de ensaio.

## Rollback

As mudanças são aditivas: o código atual ignora as colunas e tabelas novas. Reverter o deploy (Vercel → Instant Rollback) já basta. Remover colunas só com migração nova, se um dia for necessário.
