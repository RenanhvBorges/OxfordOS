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
  - `SET LOCAL lock_timeout = '10s'` e `statement_timeout = '60s'`: se uma tabela estiver travada ou um comando demorar demais, o build falha (rollback total) em vez de deixar o app esperando.
  - Insere a Oxford (`00000000-0000-0000-0000-000000000001`, slug `oxford`).
  - Copia todos os usuários para `organization_members` com o `is_admin`/`is_active` atuais.
  - Idempotente (`ON CONFLICT DO NOTHING`).
- `0026_organization_id.sql`: `ADD COLUMN organization_id uuid NOT NULL DEFAULT '<Oxford>'` e FK para `organizations` em 42 tabelas.
  - No PostgreSQL ≥ 11, default constante **não reescreve** a tabela e **não dispara** os triggers de imutabilidade (`approval_log`, `agent_action_log`).
  - O código atual não informa a coluna → o banco grava a Oxford.
  - Custo: cada `ADD COLUMN` trava a tabela (ACCESS EXCLUSIVE) até o fim da transação, e cada FK lê a tabela inteira para validar. Com o volume atual são segundos (a confirmar no ensaio); cresce com o tamanho das tabelas. Por isso o ensaio abaixo mede o tempo e o deploy deve ser fora do horário dos crons.

As três rodam **na mesma transação** (o migrador do Drizzle agrupa as pendentes): ou entram todas, ou nenhuma.

## Testes

`tests/integration/organizacoes.test.ts` monta o banco como era antes (migrações 0000–0023), com dados (inclusive nos logs imutáveis), aplica as novas e confere: Oxford criada, membros copiados, toda linha com a Oxford, coluna NOT NULL + FK em toda tabela tenant, inserção "à moda antiga" vai para a Oxford, logs continuam imutáveis, o SQL de dados da 0025 roda duas vezes sem mudar nada (teste confirmado: sem `ON CONFLICT` ele falha) e todo nome em `GLOBAL_TABLES` existe no schema.

Quem pega tabela tenant esquecida: este teste (tabela no schema sem a coluna no banco) + o passo do CI que compara schema × migrações (coluna na migração sem `organizationIdColumn()` no schema).

## Pendências conhecidas (vão para 2b em diante)

- **Filiação defasada.** Depois da 2a, `users.is_admin`/`is_active` continuam sendo a fonte de verdade; usuários novos não ganham linha em `organization_members` e promoções/desativações não são copiadas. Nada lê essa tabela ainda. Na 2b, **antes** de trocar a leitura: gravar a filiação junto com o usuário (escrita dupla) e ressincronizar com `ON CONFLICT DO UPDATE` (não só ignorar), para um desativado não voltar ativo. Na 2e, uma só fonte de verdade.
- **Default Oxford é temporário e perigoso.** Um INSERT que esqueça a org grava em silêncio na Oxford. Regra: **nenhuma organização além da Oxford em produção antes da 2e** (default removido, falha fechada). Na 2b, teste/lint que acuse INSERT tenant dependendo do default; na 2c, o `WITH CHECK` do RLS barra escrita na org errada.
- **Unicidades globais:** `roles.key` e `platform_credentials.platform` viram `unique(organization_id, …)` na 2b (ajustando os `onConflict` dos seeds). Tokens (`invitations`, `client_magic_links`, `client_sessions`, `users.email`) continuam únicos globais de propósito, mas sob RLS a busca por token precisa do caminho de sistema.
- **Mesma org entre pai e filho:** a FK simples não impede `tasks.client_id` apontar para cliente de outra org. Avaliar FK composta `(organization_id, id)` nas relações críticas ou teste de consistência na 2c.
- **Último admin:** quando `organization_members` virar fonte de verdade, impedir org sem admin ativo (2b).
- Índices por `organization_id` entram quando as queries passarem a filtrar por tenant (2b).

## Ensaio recomendado antes do merge (dono)

0. (Só leitura, na produção) No SQL Editor do Neon: `select relname, n_live_tup from pg_stat_user_tables order by n_live_tup desc limit 10;` — mostra as maiores tabelas (estimativa).
1. Neon Console → projeto → **Branches** → *Create branch* a partir da branch de produção (nome: `ensaio-fase-2a`).
2. Copie a *connection string* (direta, sem `-pooler`) da branch nova.
3. Na sua máquina, no checkout deste PR: `time DATABASE_URL="<string da branch>" npm run db:migrate` (anote o tempo: é por quanto tempo as tabelas ficam travadas no deploy).
4. No SQL Editor do Neon, na branch de ensaio: `select count(*) from organization_members;` (deve ser o número de usuários) e `select count(*) from tasks where organization_id <> '00000000-0000-0000-0000-000000000001';` (deve ser 0).
5. Apague a branch de ensaio.

## Rollback

As mudanças são aditivas: o código atual ignora as colunas e tabelas novas. Reverter o deploy (Vercel → Instant Rollback) já basta. Remover colunas só com migração nova, se um dia for necessário.
