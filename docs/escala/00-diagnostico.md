# 00 — Diagnóstico do OxfordOS para multi-tenant

> Fase 0 da missão "OxfordOS como SaaS multi-agência". Base: `main` em `8dc9f25` (dez/2026).
> Legenda: **[verificado]** = conferido no código ou em doc oficial citada · **[a confirmar]** = hipótese.

## 1. Resumo

- **47 tabelas** em `src/db/schema.ts`. Nenhuma tem `organization_id`; todo dado atual é da Oxford.
- **56 arquivos** importam o cliente `db` diretamente (`src/db/index.ts`), sem camada que imponha filtro por organização. **[verificado]**
- O app conecta ao Postgres com um único papel (provavelmente o dono do banco, `neondb_owner`) **[a confirmar no Console do Neon]**. Se for o dono/membro de `neon_superuser`, ele tem `BYPASSRLS` e o RLS não teria efeito.
- Migrações rodam no `build` de **todo** deploy, inclusive preview (`package.json` → `tsx src/db/migrate-on-build.ts && next build`). **[verificado]**
- Baseline `/verificar` no `main`: `npm run lint` 0 erros/9 avisos · `npx tsc --noEmit` ok · `npm run build:app` ok. **[verificado]**
- Não há testes automatizados nem CI de PR (só 2 workflows de cron). **[verificado]**

## 2. Inventário de tabelas

Classes: **G** = global (plataforma, sem `organization_id`) · **T** = tenant (recebe `organization_id NOT NULL` + RLS) · **P** = nova tabela de plataforma.

"Vínculo do backfill": todas as linhas existentes são da Oxford, então o backfill é a constante `<UUID da org Oxford>` (ver [ADR-0003](adr/0003-migracao-sem-downtime.md)). A coluna também indica **de qual pai a organização pode ser derivada** — usada nos testes de consistência (filho e pai na mesma org).

| Tabela | Classe | Vínculo / derivação | Observações |
|---|---|---|---|
| users | G | — | Identidade global. `is_admin` e `is_active` são globais hoje → passam para `organization_members`. Visibilidade entre orgs só via filiação. |
| sessions | G | — | Better Auth. Ganha `active_organization_id` ([ADR-0001](adr/0001-tenancy-e-rls.md)). |
| accounts | G | — | Better Auth (senha). `lib/users.ts` insere direto. |
| verifications | G | — | Better Auth. |
| permissions | G | — | Catálogo de código (`lib/rbac.ts`). |
| roles | T | constante Oxford | Hoje `key` é único global → vira único por `(organization_id, key)`. Cargos de novas orgs nascem de modelo. |
| role_permissions | T | `role_id → roles` | |
| user_roles | T | `role_id → roles` | Cargo é por organização. |
| invitations | T | constante Oxford | Resolução por token sem org conhecida → função de sistema. |
| invitation_roles | T | `invitation_id` | |
| clients | T | constante Oxford | |
| client_members | T | `client_id` | |
| client_users | T | `client_id` | `unique(access_token_hash)` global; resolução do link permanente por sistema. |
| client_magic_links | T | `client_user_id` | Lookup por token → sistema. |
| client_sessions | T | `client_user_id` | Lookup por cookie → sistema. |
| tasks | T | `client_id` (nulo permitido) | Maior volume esperado. `area` é texto livre ligado a enums de código. |
| task_links | T | `task_id` | |
| task_activity | T | `task_id` | |
| sos_requests | T | `task_id` | |
| quality_audits | T | `task_id` | |
| deliverables | T | `client_id` | |
| deliverable_links | T | `deliverable_id` | |
| approval_log | T | `deliverable_id` | **Imutável** (trigger em `0004`). `ADD COLUMN … DEFAULT` não dispara trigger de UPDATE (ver ADR-0003). |
| support_tickets | T | `client_id` | |
| ticket_messages | T | `ticket_id` | |
| notifications | T | `user_id` (+ origem) | Hoje sem org; usuário em várias orgs precisa filtrar. |
| chat_messages | T | `client_id` | |
| chat_reads | T | `client_id` | |
| custom_metrics | T | constante Oxford | Hoje "vale para todos os clientes" → por org. |
| onboarding_template_steps | T | constante Oxford | Hoje modelo global → por org, copiado de modelo da plataforma. |
| client_onboardings | T | `client_id` | |
| client_onboarding_steps | T | `onboarding_id` | |
| client_integrations | T | `client_id` | Unicidade da loja Shopify continua **global** (uma loja não pode estar em duas orgs). Webhooks resolvem por domínio → sistema. |
| platform_credentials | T | constante Oxford | PK hoje é `platform` → vira `(organization_id, platform)`. |
| metric_snapshots | T | `client_id` / `integration_id` | Volume alto; índice novo começa por `organization_id`. |
| ai_providers | T | `owner_id` | Chaves de IA cifradas. |
| ai_agents | T | `owner_id` | |
| agent_schedules | T | `agent_id` | |
| agent_runs | T | `agent_id` | |
| agent_chat_messages | T | `agent_id` | |
| agent_test_messages | T | `agent_id` | |
| agent_clients | T | `agent_id` / `client_id` | |
| client_documents | T | `client_id` | |
| client_document_versions | T | `document_id` | |
| agent_memories | T | `agent_id` | |
| agent_run_steps | T | `run_id` | |
| agent_action_log | T | constante Oxford | **Imutável**, sem FKs, triggers UPDATE/DELETE/TRUNCATE (`0023`). Mesma estratégia do `approval_log`. |
| organizations | P (nova) | — | id, nome, slug único, status (trial/ativa/suspensa/cancelada), `trial_ends_at`, `plan_id`, configurações. |
| organization_members | P (nova) | — | `unique(user_id, organization_id)`, `is_admin`, `is_active`. |
| plans | P (nova) | — | Plano atribuído no console (sem gateway). |
| platform_admins | P (nova) | — | Operadores da plataforma (console). |
| org_templates (+ itens) | P (nova) | — | "Modelo Oxford" e "Agência enxuta": cargos, áreas, passos de onboarding. |

Total: 5 globais existentes, 42 tenant, 5+ novas de plataforma.

**Migrações — achados** **[verificado]**:
- `0009_client_members.sql` está no diretório mas **não** no `meta/_journal.json` (arquivo órfão; não roda). Coexiste com `0009_operacoes_foco_kpis.sql` e `0011_client_members.sql`.
- `0011_client_members.sql` diz no comentário que "um preview anterior desta mudança já pode ter criado a tabela" → evidência de que **deploys de preview já migraram o banco de produção**.

## 3. Acesso ao banco por arquivo

### 3.1 Arquivos que usam `db` diretamente (tabelas importadas do schema e operações)

Gerado por análise estática dos imports e das chamadas `db.*`/`tx.*` (contagem de ocorrências; não de execuções).

| Arquivo | Tabelas | Operações |
|---|---|---|
| `src/app/(cliente)/portal/actions.ts` | deliverables | select:1 |
| `src/app/(cliente)/portal/desempenho/page.tsx` | clients | select:1 |
| `src/app/(interno)/admin/cargos/actions.ts` | role_permissions | delete:1 insert:1 transaction:1 |
| `src/app/(interno)/admin/cargos/page.tsx` | role_permissions | select:1 |
| `src/app/(interno)/admin/usuarios/actions.ts` | invitations, user_roles, users | delete:3 insert:1 select:3 transaction:1 update:1 |
| `src/app/(interno)/admin/usuarios/page.tsx` | tasks | select:1 |
| `src/app/(interno)/chat/[clientId]/page.tsx` | clients | select:1 |
| `src/app/(interno)/clientes/[id]/documentos/page.tsx` | clients | select:1 |
| `src/app/(interno)/clientes/[id]/integration-actions.ts` | client_integrations | delete:1 insert:1 select:1 update:1 |
| `src/app/(interno)/clientes/[id]/onboarding/page.tsx` | clients | select:1 |
| `src/app/(interno)/clientes/[id]/page.tsx` | client_users, clients, users | select:2 |
| `src/app/(interno)/clientes/actions.ts` | approval_log, client_magic_links, client_members, client_sessions, client_users, clients | delete:5 insert:3 select:5 transaction:1 update:5 |
| `src/app/(interno)/head/actions.ts` | sos_requests, tasks | select:2 |
| `src/app/(interno)/tarefas/[id]/page.tsx` | ai_agents, deliverable_links | select:2 |
| `src/app/(interno)/tarefas/actions.ts` | agent_clients, ai_agents, tasks, users | select:7 |
| `src/app/(interno)/tarefas/deliverable-actions.ts` | tasks | select:1 |
| `src/app/(interno)/tarefas/sos-actions.ts` | tasks | select:1 |
| `src/db/bootstrap-admin.ts` | roles, user_roles | insert:1 select:1 |
| `src/db/demo-seed.ts` | clients, roles, tasks, user_roles, users | insert:3 select:4 |
| `src/db/seed.ts` | permissions, role_permissions, roles | insert:3 select:2 update:1 |
| `src/lib/ads/credentials.ts` | platform_credentials | delete:1 insert:1 select:1 |
| `src/lib/agents/actions/executor.ts` | agent_action_log, client_integrations | execute:4 insert:5 select:6 transaction:2 |
| `src/lib/agents/actions/log-service.ts` | agent_action_log, ai_agents | select:2 |
| `src/lib/agents/agent-service.ts` | agent_clients, agent_runs, agent_schedules, ai_agents, ai_providers, clients | delete:2 insert:3 select:10 transaction:2 update:1 |
| `src/lib/agents/conversation-service.ts` | agent_chat_messages, agent_runs, agent_test_messages, ai_agents | delete:1 insert:2 select:4 |
| `src/lib/agents/document-service.ts` | client_document_versions, client_documents | delete:2 execute:1 insert:3 select:6 transaction:1 update:1 |
| `src/lib/agents/memory-service.ts` | agent_memories | execute:1 insert:1 select:2 transaction:1 |
| `src/lib/agents/provider-service.ts` | ai_providers | delete:1 insert:1 select:2 |
| `src/lib/agents/run-service.ts` | agent_run_steps, agent_runs, agent_schedules, ai_agents, users | execute:2 insert:1 select:5 transaction:2 update:3 |
| `src/lib/agents/schedule-runner.ts` | agent_runs, agent_schedules, ai_agents, clients | insert:1 select:4 update:3 |
| `src/lib/agents/schedule-service.ts` | agent_schedules, ai_agents, clients | delete:1 execute:1 insert:1 select:7 transaction:1 update:2 |
| `src/lib/agents/task-assign.ts` | agent_clients, ai_agents | select:3 |
| `src/lib/agents/task-runner.ts` | agent_clients, agent_runs, ai_agents, clients, tasks | insert:1 select:3 update:1 |
| `src/lib/agents/team-chat-service.ts` | agent_runs, ai_agents, chat_messages, clients, users | insert:1 select:4 selectDistinct:1 update:2 |
| `src/lib/agents/tools/registry.ts` | agent_clients, agent_run_steps, clients | insert:1 select:1 |
| `src/lib/chat-service.ts` | ai_agents, chat_messages, chat_reads, clients, users | insert:2 select:4 update:1 |
| `src/lib/client-auth.ts` | client_magic_links, client_sessions, client_users, clients | delete:1 insert:1 select:4 update:2 |
| `src/lib/client-service.ts` | approval_log, client_integrations, client_users, clients, deliverables, tasks | delete:2 select:8 transaction:1 |
| `src/lib/custom-metrics.ts` | custom_metrics | delete:1 insert:1 select:1 update:1 |
| `src/lib/deliverable-service.ts` | approval_log, client_users, deliverable_links, deliverables, task_activity, tasks | insert:5 select:9 transaction:1 update:4 |
| `src/lib/head-service.ts` | clients, quality_audits, sos_requests, task_activity, tasks, users | insert:5 select:8 update:1 |
| `src/lib/health-service.ts` | clients, tasks, users | select:2 |
| `src/lib/invitations.ts` | invitation_roles, invitations, user_roles, users | insert:3 query.userRoles:1 select:2 update:2 |
| `src/lib/metrics-service.ts` | client_integrations, metric_snapshots | delete:2 insert:1 select:3 update:2 |
| `src/lib/notification-service.ts` | notifications | insert:1 select:2 update:3 |
| `src/lib/onboarding-service.ts` | client_members, client_onboarding_steps, client_onboardings, clients, onboarding_template_steps, roles, task_activity, tasks, user_roles, users | delete:4 insert:5 select:15 selectDistinct:1 transaction:4 update:6 |
| `src/lib/queries.ts` | client_members, clients, invitations, permissions, role_permissions, roles, user_roles, users | select:12 |
| `src/lib/recurrence.ts` | task_activity, tasks | insert:2 select:2 |
| `src/lib/sales-service.ts` | client_integrations, metric_snapshots | select:1 |
| `src/lib/scope.ts` | client_members, clients, tasks | select:3 selectDistinct:1 |
| `src/lib/session.ts` | permissions, role_permissions, roles, user_roles, users | select:3 |
| `src/lib/shopify/store.ts` | client_integrations | delete:1 insert:1 select:3 update:2 |
| `src/lib/task-service.ts` | ai_agents, clients, task_activity, task_links, tasks, users | delete:3 insert:3 select:8 update:2 |
| `src/lib/ticket-service.ts` | clients, support_tickets, ticket_messages, users | insert:4 select:12 transaction:3 update:3 |
| `src/lib/users.ts` | accounts, users | insert:2 select:1 |

Fora da tabela: `src/lib/auth.ts` (Better Auth via `drizzleAdapter`, tabelas `users/sessions/accounts/verifications`), `src/db/migrate-on-build.ts` (migrador), `src/db/index.ts` (cliente único, `postgres(url, { prepare: false })`).

**Implicação**: na Fase 2 todo acesso passa por `withTenant(orgId, tx => …)`; o import de `@/db` fora de `src/lib/db/` passa a ser erro de lint. Os 56 arquivos acima são a lista de trabalho.

### 3.2 Pontos de entrada (Server Actions, rotas, páginas, layouts) → serviços

Todos os pontos de entrada abaixo precisarão obter a organização ativa (sessão interna) ou a organização do cliente (sessão de portal) antes de chamar serviços.

| Tipo | Arquivo (`src/app/…`) | Serviços / acesso |
|---|---|---|
| action | `src/app/(auth)/convite/[token]/actions.ts` | invitations  |
| page | `src/app/(auth)/convite/[token]/page.tsx` | invitations  |
| layout | `src/app/(auth)/layout.tsx` | — |
| page | `src/app/(auth)/login/page.tsx` | — |
| action | `src/app/(cliente)/portal/actions.ts` | db client-auth deliverable-service metrics-service  |
| page | `src/app/(cliente)/portal/chamados/[id]/page.tsx` | client-auth ticket-service  |
| action | `src/app/(cliente)/portal/chamados/actions.ts` | client-auth ticket-service  |
| page | `src/app/(cliente)/portal/chamados/page.tsx` | client-auth ticket-service  |
| page | `src/app/(cliente)/portal/desempenho/page.tsx` | db client-auth custom-metrics metrics-service  |
| route | `src/app/(cliente)/portal/entrar/[token]/route.ts` | client-auth  |
| page | `src/app/(cliente)/portal/historico/page.tsx` | client-auth deliverable-service  |
| layout | `src/app/(cliente)/portal/layout.tsx` | client-auth onboarding-service  |
| page | `src/app/(cliente)/portal/login/page.tsx` | — |
| page | `src/app/(cliente)/portal/onboarding/page.tsx` | client-auth onboarding-service  |
| page | `src/app/(cliente)/portal/page.tsx` | client-auth deliverable-service  |
| action | `src/app/(interno)/admin/cargos/actions.ts` | db session  |
| page | `src/app/(interno)/admin/cargos/page.tsx` | db queries  |
| action | `src/app/(interno)/admin/integracoes/actions.ts` | ads ads/credentials ads/google ads/meta metrics-service session shopify/app-credentials  |
| page | `src/app/(interno)/admin/integracoes/page.tsx` | ads ads/credentials ads/google-oauth shopify/app-credentials shopify/oauth  |
| layout | `src/app/(interno)/admin/layout.tsx` | session  |
| action | `src/app/(interno)/admin/onboarding/actions.ts` | onboarding-service session  |
| page | `src/app/(interno)/admin/onboarding/page.tsx` | onboarding-service  |
| page | `src/app/(interno)/admin/page.tsx` | — |
| action | `src/app/(interno)/admin/usuarios/actions.ts` | db invitations queries session  |
| page | `src/app/(interno)/admin/usuarios/page.tsx` | db queries  |
| action | `src/app/(interno)/agentes/[id]/actions.ts` | agents/access agents/actions/executor agents/agent-service agents/conversation-service agents/cron agents/memory-service agents/schedule-runner agents/schedule-service  |
| page | `src/app/(interno)/agentes/[id]/page.tsx` | agents/access agents/actions/log-service agents/agent-service agents/conversation-service agents/memory-service agents/provider-service agents/run-service agents/schedule-service scope session  |
| action | `src/app/(interno)/agentes/actions.ts` | agents/access agents/agent-service agents/provider-service  |
| action | `src/app/(interno)/agentes/chat/actions.ts` | agents/access agents/conversation-service  |
| page | `src/app/(interno)/agentes/chat/page.tsx` | agents/access agents/agent-service agents/conversation-service  |
| layout | `src/app/(interno)/agentes/layout.tsx` | agents/access session  |
| page | `src/app/(interno)/agentes/novo/page.tsx` | agents/access agents/provider-service scope  |
| page | `src/app/(interno)/agentes/page.tsx` | agents/access agents/agent-service agents/provider-service  |
| action | `src/app/(interno)/agentes/provedores/actions.ts` | agents/access agents/provider-service  |
| page | `src/app/(interno)/agentes/provedores/page.tsx` | agents/access agents/provider-service  |
| page | `src/app/(interno)/chamados/[id]/page.tsx` | notification-service scope session ticket-service  |
| action | `src/app/(interno)/chamados/actions.ts` | session ticket-service  |
| page | `src/app/(interno)/chamados/page.tsx` | session ticket-service  |
| page | `src/app/(interno)/chat/[clientId]/page.tsx` | db agents/team-chat-service chat-service scope session  |
| action | `src/app/(interno)/chat/actions.ts` | agents/team-chat-service chat-service session  |
| layout | `src/app/(interno)/chat/layout.tsx` | chat-service session  |
| page | `src/app/(interno)/chat/page.tsx` | chat-service session  |
| action | `src/app/(interno)/clientes/[id]/documentos/actions.ts` | agents/access agents/document-service scope session  |
| page | `src/app/(interno)/clientes/[id]/documentos/page.tsx` | db agents/access agents/document-service scope session  |
| action | `src/app/(interno)/clientes/[id]/integration-actions.ts` | db ads ads/credentials ads/google ads/meta crypto metrics-service scope session  |
| action | `src/app/(interno)/clientes/[id]/onboarding/actions.ts` | onboarding-service session  |
| page | `src/app/(interno)/clientes/[id]/onboarding/page.tsx` | db onboarding-service scope session  |
| page | `src/app/(interno)/clientes/[id]/page.tsx` | db agents/access custom-metrics metrics-service onboarding-service queries sales-service scope session task-service  |
| action | `src/app/(interno)/clientes/[id]/performance-actions.ts` | metrics-service scope session  |
| action | `src/app/(interno)/clientes/actions.ts` | db client-auth client-service scope session  |
| action | `src/app/(interno)/clientes/custom-metric-actions.ts` | custom-metrics session  |
| page | `src/app/(interno)/clientes/page.tsx` | queries scope session  |
| page | `src/app/(interno)/cronograma/page.tsx` | — |
| page | `src/app/(interno)/filas/[area]/page.tsx` | queries scope session task-service  |
| page | `src/app/(interno)/filas/page.tsx` | scope session task-service  |
| page | `src/app/(interno)/gestao/page.tsx` | health-service session  |
| action | `src/app/(interno)/head/actions.ts` | db head-service org session  |
| page | `src/app/(interno)/head/page.tsx` | head-service org session  |
| layout | `src/app/(interno)/layout.tsx` | agents/access chat-service notification-service org recurrence session ticket-service  |
| action | `src/app/(interno)/notificacoes/actions.ts` | notification-service session  |
| page | `src/app/(interno)/notificacoes/page.tsx` | agents/agent-service notification-service session  |
| page | `src/app/(interno)/onboarding/page.tsx` | onboarding-service scope session  |
| page | `src/app/(interno)/page.tsx` | queries scope session task-service  |
| page | `src/app/(interno)/tarefas/[id]/page.tsx` | db agents/task-assign deliverable-service head-service onboarding-service queries scope session task-service  |
| action | `src/app/(interno)/tarefas/actions.ts` | db agents/task-assign agents/task-runner recurrence scope session task-service  |
| action | `src/app/(interno)/tarefas/deliverable-actions.ts` | db deliverable-service scope session  |
| page | `src/app/(interno)/tarefas/nova/page.tsx` | agents/task-assign queries scope session  |
| action | `src/app/(interno)/tarefas/sos-actions.ts` | db head-service scope session  |
| route | `src/app/api/auth/[...all]/route.ts` | auth  |
| route | `src/app/api/chat/[clientId]/route.ts` | agents/team-chat-service chat-service scope session  |
| route | `src/app/api/chat/resumo/route.ts` | chat-service session  |
| route | `src/app/api/cron/agentes/route.ts` | agents/schedule-runner agents/task-runner  |
| route | `src/app/api/cron/sla/route.ts` | ticket-service  |
| route | `src/app/api/integracoes/google/callback/route.ts` | ads/credentials ads/google ads/google-oauth session  |
| route | `src/app/api/integracoes/google/conectar/route.ts` | ads/google-oauth session  |
| route | `src/app/api/integracoes/shopify/callback/route.ts` | metrics-service scope session shopify/app-credentials shopify/client shopify/oauth shopify/store  |
| route | `src/app/api/integracoes/shopify/conectar/route.ts` | scope session shopify/app-credentials shopify/oauth shopify/store  |
| route | `src/app/api/integracoes/shopify/webhooks/route.ts` | shopify/app-credentials shopify/oauth shopify/store  |
| route | `src/app/api/notificacoes/resumo/route.ts` | chat-service notification-service session ticket-service  |
| layout | `src/app/layout.tsx` | — |

### 3.3 Scripts e acessos fora de requisição

| Script | Uso | Tenancy |
|---|---|---|
| `src/db/migrate-on-build.ts` | migra no build (`DATABASE_URL_UNPOOLED` ou `DATABASE_URL`) | papel dono; deve sair do build de preview |
| `src/db/seed.ts` | permissões e cargos padrão | vira "aplicar modelo à org X" |
| `src/db/bootstrap-admin.ts` | cria admin inicial | vira "criar org + admin" (console) |
| `src/db/demo-seed.ts` | dados de demonstração | só em branch de dev, com org explícita |
| `src/db/run-ads-sync.ts`, `src/db/run-recurrence.ts` | execução manual de sync/recorrência | iterar orgs via dispatcher |

## 4. Estrutura e marca "Oxford" fixas no código

### 4.1 Estrutura (regra de negócio)

| Onde | O que está fixo | Destino |
|---|---|---|
| `src/lib/rbac.ts` | 17 cargos (`ROLES`), `ADMIN_ROLE_KEYS = ["ceo","coo"]`, `BASELINE` | Modelo "Oxford" de cargos; admin = `organization_members.is_admin` |
| `src/lib/org.ts` | `OPERATOR_AREA` e `HEAD_AREAS` (cargo → áreas) | Tabela por org (cargo ↔ área) |
| `src/lib/scope.ts` | `CLIENT_SCOPED_ROLES = ["pm","gestor_trafego"]` | Atributo do cargo por org |
| `src/db/schema.ts` | `TASK_AREA` (trafego, design, edicao, copy, landing_page, ia, geral), `sectorEnum`, `ONBOARDING_ROLE` (cs, pm, gestor_trafego) | Áreas e papéis de onboarding por org |
| `src/lib/business-hours.ts` | Expediente 9–18h seg–sex, UTC-3, sem feriados | Configuração da org |
| `src/lib/dates.ts` | `TZ = "America/Sao_Paulo"`, offset fixo −3h | Fuso da org (manter Brasil como padrão; D5) |
| `onboarding_template_steps` / `custom_metrics` | Modelos globais | Por org, copiados de modelo |

### 4.2 Marca e textos

| Onde | Conteúdo |
|---|---|
| `src/app/layout.tsx:19-20` | `title: "OxfordOS"`, descrição "Sistema de gestão interna da Oxford Soluções Digitais" |
| `src/app/globals.css:4-13` | tokens "Oxford Blue"/Terracota (identidade visual) |
| `src/app/(interno)/layout.tsx:81`, `src/app/(auth)/layout.tsx:10`, `src/app/(cliente)/portal/layout.tsx:21` | logo `/brand/*` e alt "Oxford Soluções Digitais", "© Oxford Soluções Digitais" |
| `src/app/(cliente)/portal/login/page.tsx:33`, `portal/onboarding/page.tsx:29`, `portal/chamados/*` | textos ao cliente citando a Oxford |
| `src/lib/ticket-meta.ts:14`, `src/components/ticket-thread.tsx:41` | "Aguardando a Oxford", "· Oxford" |
| `src/app/(auth)/login/page.tsx:59`, `admin/usuarios/users-client.tsx:114` | placeholder `@oxford.com` |
| `admin/integracoes/integracoes-client.tsx:159`, `admin/integracoes/actions.ts`, `clientes/[id]/integration-actions.ts`, `integrations-panel.tsx:291` | instruções/mensagens sobre BM e MCC "da Oxford" |
| `src/lib/ads/meta.ts:109`, `src/lib/ads/google.ts:123`, `src/lib/agents/actions/adapters.ts:205` | mensagens de erro citando BM/MCC da Oxford |
| `src/lib/agents/run-service.ts:31`, `task-runner.ts:47`, `team-chat-service.ts:223`, `tools/registry.ts:234` | prompts de agentes ("sistema interno da Oxford", "equipe Oxford") |
| `admin/layout.tsx:29`, `clientes/clientes-client.tsx:55`, `chamados/page.tsx:47`, `agentes/[id]/schedules-panel.tsx:353`, `agentes/provedores/providers-client.tsx:114` | textos de UI interna |
| `src/lib/client-cookie.ts:3`, `src/lib/shopify/oauth.ts:11`, `src/lib/ads/google-oauth.ts:4` | cookies `oxford_client_session`, `oxford_shopify_oauth`, `oxford_google_oauth_state` |
| `src/lib/crypto.ts:24` | salt `"oxfordos-cred-salt"` |
| `public/brand/*` | logos |

Os demais ~50 matches de "Oxford" são comentários. **Decisão para a Fase 3**: nome do produto e marca da plataforma ficam em uma constante; nome/logo/cor da organização vêm de `organizations.settings`. Cookies e salt **não** mudam de nome (trocar invalida sessões e credenciais cifradas).

## 5. Variáveis de ambiente

| Variável | Onde | Natureza | Futuro |
|---|---|---|---|
| `DATABASE_URL` | `db/index.ts`, `migrate-on-build.ts` | segredo | papel **app** (sem BYPASSRLS) |
| `DATABASE_URL_UNPOOLED` | `migrate-on-build.ts` | segredo | papel **dono** (migrações) |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | `auth.ts`; secret também é fallback da cifra | segredo | separar da cifra (ADR-0004) |
| `ENCRYPTION_KEY` | `crypto.ts` | segredo | vira chave versionada (`ENCRYPTION_KEYS`) |
| `CRON_SECRET`, `APP_URL` | rotas `/api/cron/*`, workflows | segredo/config | substituídos pela fila (ADR-0002) |
| `META_ACCESS_TOKEN`, `META_APP_SECRET`, `META_API_VERSION` | `ads/credentials.ts`, `ads/meta.ts`, `admin/integracoes/page.tsx` | segredo | token só no modo legado Oxford; app secret é da plataforma |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | `ads/google.ts`, `agents/actions/adapters.ts`, `ads/google-oauth.ts` | segredo | ver risco R9 (aposentadoria do developer token) |
| `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET` | `ads/google-oauth.ts`, `ads/google.ts` | segredo | app OAuth da plataforma |
| `GOOGLE_ADS_REFRESH_TOKEN`, `GOOGLE_ADS_LOGIN_CUSTOMER_ID`, `GOOGLE_ADS_API_VERSION` | `ads/credentials.ts`, `ads/google.ts` | segredo/config | refresh token só no modo legado; MCC por org |
| `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_API_VERSION` | `shopify/app-credentials.ts` | segredo | app da plataforma |
| `ADS_MODE`, `AGENTS_ENABLED`, `AGENTS_ACTIONS_ENABLED` | ads e agentes | flag | flags globais + por org |
| `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `NODE_ENV` | URLs absolutas | plataforma | — |

Achado: `src/lib/ads/credentials.ts` tenta credencial da integração → `platform_credentials` → env. **Se a decifragem falhar, cai em silêncio para o env** (token da Oxford). Em multi-tenant isso faria a org X usar a credencial da Oxford → risco R6.

## 6. Jobs e gatilhos em segundo plano

| Gatilho | Onde | Faz | Problema para escala |
|---|---|---|---|
| GitHub Actions cron `*/5` | `.github/workflows/avisos-chamados.yml` → `/api/cron/sla` | lembretes de SLA de chamados | depende do GitHub; sem retry/observabilidade; GitHub não garante horário exato **[a confirmar na doc do GitHub]** |
| GitHub Actions cron `*/5` | `.github/workflows/agentes-agendados.yml` → `/api/cron/agentes` (`maxDuration 120`) | `processDueSchedules` (lote 3) + `processDueAgentTasks` | lote fixo para a plataforma toda; uma org pode consumir tudo |
| `after()` no layout interno | `src/app/(interno)/layout.tsx` | `materializeRecurrencesIfDue` (estado em memória `lastRunAt`, 30 min) e `processSlaRemindersIfDue` | estado em memória por instância; roda na navegação do usuário |
| `after()` | `chat/actions.ts:26` | resposta de agente mencionado no chat | chamada de IA pendurada na requisição |
| `after()` / direto | `tarefas/actions.ts:122,228` | materializar recorrências | idem |
| Poller 60s | `/api/notificacoes/resumo` → também chama `processSlaRemindersIfDue` | contador de notificações + SLA | custo cresce com usuários |
| Polling 4s / 10s | `chat/[clientId]/chat-panel.tsx`, lista de chat | chat interno | custo de invocação (medir na Fase 7) |
| Manual | sync de anúncios (`metrics-service.syncIntegration`, `CONCURRENCY 4`), `src/db/run-ads-sync.ts` | coleta Meta/Google/Shopify | sem agendamento; sem limite por org |
| Execução de agente | `run-service` (`TOOL_MAX_STEPS 10`, `TOOL_DEADLINE_MS 100_000`, `PROVIDER_TIMEOUT_MS 90_000`) | loop de ferramentas | roda dentro de requisição de até 120 s |

## 7. Riscos

| # | Risco | Impacto | Mitigação (fase) |
|---|---|---|---|
| R1 | Migração rodando no build de **preview** contra o banco de produção | quebra produção por branch não aprovada | Fase 1: só migrar em produção; preview usa branch do Neon |
| R2 | Migração aplicada e `next build` falha depois | schema novo + código velho | expandir→contrair: toda migração compatível com o código anterior |
| R3 | App conecta como dono/BYPASSRLS | RLS sem efeito | Fase 2: papel app NOBYPASSRLS, não dono; teste que falha se o papel atual ignorar RLS |
| R4 | Vazamento entre orgs por query sem filtro (56 arquivos) | incidente grave de dados | `withTenant` + RLS FORCE (falha fechada) + lint + testes de isolamento |
| R5 | `users.is_admin/is_active` globais | admin de uma org vira admin de todas | migrar para `organization_members` |
| R6 | Fallback silencioso de credencial para env | org usa credencial da Oxford | remover fallback fora do modo legado; erro explícito |
| R7 | Cifra sem versão e com fallback para `BETTER_AUTH_SECRET` | rotação impossível; trocar segredo de auth quebra credenciais | ADR-0004 |
| R8 | Tabelas imutáveis (`approval_log`, `agent_action_log`) | backfill por UPDATE falha | `ADD COLUMN … DEFAULT` constante (sem UPDATE) |
| R9 | Google Ads: developer token aposentado em 09/09/2026; acesso passa a ser pelo projeto Google Cloud | sync pode parar se o projeto não estiver aprovado | verificar já (pré-requisito externo E4) |
| R10 | Cota Google Ads: ~20 consultas por conta por sync (5 períodos × ~4 queries) **[estimativa a partir do código]** | com nível Basic (15.000 operações/dia) ≈ 750 syncs de conta/dia na plataforma inteira | redesenhar sync (série diária única → derivar períodos) e/ou nível Standard |
| R11 | Meta: gerenciar contas de terceiros exige acesso avançado (App Review + verificação de empresa) | integração por org bloqueada até aprovação | pré-requisito externo E3, longo prazo |
| R12 | Shopify: app em várias lojas não relacionadas exige distribuição pública com revisão | OAuth por org bloqueado | pré-requisito E5; confirmar distribuição atual do app |
| R13 | Links de portal permanentes (`/portal/entrar/[token]`) sem org na URL | resolução precisa de lookup de sistema | função de sistema; rota legada mantida (ADR-0005) |
| R14 | Jobs no GitHub Actions + estado em memória | sem retry, sem isolamento entre orgs | Fase 4: fila com concorrência por org |
| R15 | Sem testes e sem CI de PR | regressão invisível | Fase 1 |
| R16 | Arquivo órfão `0009_client_members.sql` | confusão ao revisar migrações | remover em tarefa separada (fora do escopo) |
| R17 | Dados pessoais em sistemas de terceiros (Inngest, Sentry) fora do Brasil | LGPD | só ids nos payloads; scrubbing; avaliar região (ADR-0002/0007) |
