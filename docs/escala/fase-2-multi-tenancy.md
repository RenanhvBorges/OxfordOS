# Fase 2 — Multi-tenancy de dados

> Base: ADR-0001 (tenancy e RLS) e ADR-0003 (migração sem downtime), no PR da Fase 0. Entregue em sub-PRs; cada um vai para produção antes do próximo.

| Sub-PR | Conteúdo | Muda comportamento? |
|---|---|---|
| **2a — expandir** (este) | `organizations`, `organization_members`, org Oxford com id fixo, `organization_id` (default Oxford) + FK em 42 tabelas | Não |
| 2b1 — fundação | `withTenant`, `systemDb`, organização no usuário logado, filiação em espelho, lint contra `db` cru (com lista de legado), índices únicos por org | Não |
| 2b2… — refatoração por domínio | trocar `db` por `withTenant`/`systemDb` em lotes (tarefas, clientes, portal, chat, agentes, ads) e esvaziar a lista de legado | Não para a Oxford |
| 2c — RLS | `ENABLE` (sem `FORCE`, ver 2c) + políticas, papel `oxfordos_app`, buscas de sistema, testes de isolamento A×B | Não (app ainda conecta como dono) |
| 2d — troca de conexão | app lê `APP_DATABASE_URL` (papel `oxfordos_app`); migrações seguem no dono; conferência do papel na partida. O dono ativa o login e cria a variável | Só quando a variável existir; rollback = apagá-la e refazer o deploy |
| 2e — contrair | default de `organization_id` passa a ser a org da transação (sem contexto, falha fechada); scripts gravam a Oxford explícita; upsert de credencial no índice por org | Só para insert sem organização marcada (o app não tem nenhum, pelos testes) |
| 2f — contrair (último da Fase 2) | apagar únicos globais (`roles.key`, chave primária de `platform_credentials.platform`); filiação como fonte de verdade de admin/ativo; mudanças de equipe com trava; aceite de convite atômico; fontes servidas do repositório | Não para a Oxford |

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

## 2b1 — fundação no código

- **`src/lib/db/tenant.ts` — `withTenant(orgId, tx => …)`**: abre transação e marca `app.org_id` com `set_config(..., true)` (só vale na transação; exigência do pooler do Neon). Sem RLS ainda, não muda nada. Regra: transação curta, nunca chamar API externa dentro.
- **`src/lib/db/system.ts` — `systemDb`**: acesso sem organização, só para autenticação, resolução de token, filiação, catálogo global e laços de cron.
- **`CurrentUser.organizationId`** (`lib/session.ts`): vem de `organization_members`. Hoje sempre Oxford. Escolha entre várias orgs fica para o cadastro de agências.
- **Filiação em espelho** (`lib/org-members.ts`): `users.is_admin/is_active` seguem como fonte de verdade; criar usuário grava a filiação na mesma transação; mudar admin/ativo copia para a filiação; no login, filiação ausente é recriada e divergente é corrigida. Por isso não houve migração de ressincronização. **Substituído na 2f**: a filiação é a fonte e nada é recriado no login.
- **Lint** (`eslint.config.mjs`): qualquer import de `@/db` (nomeado, namespace, relativo `../db`, `@/db/index` ou `import()` dinâmico) é erro fora de `src/lib/db/` e `src/db/`, exceto nos arquivos de `eslint.db-legado.mjs` (53 na 2b1; vazia desde a 2b6). `systemDb` só nos arquivos de `DB_SISTEMA` (lista em `eslint.config.mjs`: filiação, autenticação, portal, convites e loja Shopify por domínio). Cada lote da refatoração removeu arquivos do legado; a lista ficou vazia na 2b6. O lint é ajuda, não garantia: quem isola de verdade é o RLS (2c).
- **`0027_unicos_por_org.sql`** (gerada): índices únicos `(organization_id, key)` em `roles` e `(organization_id, platform)` em `platform_credentials`. Os únicos globais antigos **continuam** até a 2f, para o código no ar durante o deploy não quebrar (`ON CONFLICT (platform)` precisa deles). Tabelas pequenas: lock curto. Ela não repete o `lock_timeout` da 0025 (migração gerada não é editada à mão): indo ao ar junto com a 0024–0026 herda os limites; sozinha, o risco é só esperar um lock nessas duas tabelas minúsculas.

## 2b2 — tarefas e clientes

- **`src/lib/tenant-context.ts`**: `tenantDb(tx => …)` usa a organização do contexto — `runAsOrg(orgId, fn)` (rotinas sem requisição) ou o usuário logado. Sem organização: erro nos testes (`TENANT_STRICT=true`); em produção, enquanto a Oxford for a única organização (desde a 2f), aviso `operação sem organização no contexto` + Oxford, para a Oxford não parar por um caminho ainda não migrado (mesma garantia que o DEFAULT da coluna já dá). **Meta: zero desses avisos nos logs antes da 2c.**
- Funções que recebem o usuário usam `withTenant(user.organizationId, …)` (explícito; ex.: `lib/scope.ts`, chamado também pelos agentes).
- `withTenant` aninhado: erro nos testes, aviso em produção (prenderia duas conexões do pool).
- Refatorados (saíram da lista de legado): `lib/scope.ts`, `lib/queries.ts`, `lib/task-service.ts`, `lib/client-service.ts`, `lib/recurrence.ts` e as telas/ações de `tarefas/` e `clientes/`. Faltam 42 arquivos.
- **Pessoas por organização**: `users` é global e não terá RLS; as listas de colaboradores (`listCollaborators`, `listActiveUsers`) agora filtram por `organization_members` da organização atual.
- **Recorrência por organização**: percorre as organizações em operação (`trial`/`ativa`), cada uma na sua transação; a ocorrência herda a organização do modelo; falha numa não para as outras.
- Ganhos de consistência: criar tarefa + registro de atividade, mudar status + atividade, revogar acesso do portal (links, token e sessões) agora são atômicos.
- Agentes: `runAgentTask` roda no contexto da organização da tarefa (`runAsOrg`), então o cron não cai no aviso/Oxford.
- Recorrência: filtro explícito por `organization_id` (não depende só do RLS); falha de uma org é contada e faz a próxima navegação tentar de novo; o botão manual avisa a falha.
- Pendência: inserts ainda não passam `organizationId` (dependem do DEFAULT Oxford). Com uma só org é idêntico; a 2e troca o DEFAULT para ler `app.org_id` (falha fechada sem contexto), o que cobre todos sem mexer em cada insert.
- Verificado também rodando o app localmente (build de produção + Postgres local com seed): login, início, nova tarefa, detalhe da tarefa, clientes, detalhe do cliente, filas e admin (usuários/cargos) respondem 200 e mostram os dados, sem avisos de organização no log.

## 2b3 — portal do cliente e entregáveis

- **De onde vem a organização no portal**: do registro do cliente (`clients.organization_id`), achado pelo token. O cliente não tem filiação; o navegador nunca informa a org.
- **Caminho de sistema** (`systemDb`, `lib/client-auth.ts` entrou em `DB_SISTEMA`): só as buscas por token — link de acesso (`openClientSessionFromLink`), cookie de sessão (`findClientBySessionToken`) e logout. Filtram só pelo hash/token, nunca listam. Sob RLS (2c) é o único jeito de descobrir a org antes de tê-la.
- `CurrentClient` ganhou `organizationId`. Tudo do portal depois disso usa `withTenant(client.organizationId, …)` com **filtro explícito** de organização e cliente (entregáveis, histórico, decisão, config do dashboard).
- **Não usar `tenantDb` no portal**: ele cairia na organização de um colaborador logado no mesmo navegador.
- Inserts deste lote gravam `organizationId` explícito (sessão do cliente, entregável, links, log de aprovação, atividade da tarefa). Teste de mutação: sem a org explícita na sessão, o teste falha.
- Ganhos de consistência: entregável + links atômicos; envio para aprovação (status + tarefa + atividade) atômico; link temporário antigo marcado como usado e sessão criada juntos, com marcação condicional (dois cliques não abrem duas sessões).
- Envio para aprovação agora filtra pela organização do colaborador (antes buscava só pelo id).
- Ajustes das revisões: sessão só vale se sessão, contato e cliente forem da mesma organização (falha fechada se divergirem); criar cliente e contato grava a org explícita (contato herda a do cliente); gerar link de acesso filtra pela org e é condicional (dois cliques não geram dois links); link temporário de contato desativado é recusado sem gastar o link; envio para aprovação condicional ao status.
- **Lacunas pré-existentes achadas na revisão (fora do escopo multi-tenant, propostas à parte)**: `sendDeliverableAction` não confere escopo do colaborador sobre o entregável/tarefa (só a permissão), e links de entregável aceitam qualquer esquema de URL (ex.: `javascript:`) exibido no portal. `getTicketWithMessages` busca chamado só pelo id (a posse é conferida na página).
- Saíram da lista de legado: `client-auth.ts` (agora sistema), `deliverable-service.ts`, `portal/actions.ts`, `portal/desempenho/page.tsx`. Faltam 38. **Antes da 2c, estes precisam sair da lista** (o portal depende deles).
- **Pendência para os próximos lotes**: o portal ainda chama serviços legados — chamados (`ticket-service`), onboarding (`onboarding-service`), métricas (`metrics-service`, `custom-metrics`). Ao convertê-los, as funções usadas pelo portal devem **receber a organização** (ou rodar em `runAsOrg(client.organizationId, …)`), nunca `tenantDb` puro.
- Verificado rodando o app localmente com uma agência C (não Oxford): o link abre sessão gravada na org C, `/portal` mostra só o entregável da C (o da Oxford não aparece), histórico/desempenho/chamados/onboarding respondem 200, link inválido volta ao login; nenhum aviso de organização no log.

## 2b4 — chamados, onboarding e métricas

- **Chamados** (`ticket-service`): portal com organização do cliente e filtro de cliente na própria consulta (antes a posse do chamado era conferida só na página); interno com `user.organizationId`; aviso de prazo (cron e `after()`) percorre as organizações em operação, cada uma isolada (falha de uma não para as outras).
- **Quem é avisado**: sem PM, os avisos iam para "todos os admins ativos" — globais. Agora só os admins **membros da organização** do chamado (`isMemberOfCurrentOrg`). Teste de mutação: sem o filtro, 2 testes falham.
- **Métricas** (`metrics-service`): toda função recebe a organização; snapshot novo + descarte dos antigos numa transação curta; chamadas às APIs (Meta/Google/Shopify) continuam fora de transação. "Sincronizar todos" do admin sincroniza só a organização dele; o script `npm run ads:sync` percorre as organizações. Sincronizar a partir da tela de um cliente exige que a integração seja desse cliente.
- **Métricas personalizadas**: passam a ser por organização (antes valiam para todos).
- **Onboarding**: modelo de etapas por organização; iniciar onboarding lê cliente, modelo e equipe na organização do contexto e grava tudo com `organizationId` explícito; portal com a organização do cliente.
- `tenantDb((tx, orgId) => …)`: o callback agora recebe também o id da organização, para inserts explícitos (compatível com os usos anteriores).
- Saíram da lista de legado: `ticket-service`, `onboarding-service`, `metrics-service`, `custom-metrics`. Faltam 34.
- **Ajustes das revisões (2b4)**:
  - **Trava das conexões globais da Oxford** (`ads/credentials.ts`, `usesOxfordConnections`): a tabela `platform_credentials` e as variáveis `META_ACCESS_TOKEN`/`GOOGLE_ADS_REFRESH_TOKEN` são da Oxford (modo legado, ADR D3). Integração de outra organização só usa a credencial própria; Administração → Integrações, OAuth do Google, app da Shopify e "listar contas" ficam restritos à Oxford até a Fase 5. Sem isso, com a sincronização já funcionando por organização, outra agência leria contas pelo token da Oxford ou trocaria/apagaria esse token.
  - **`canAccessClient`**: quem "vê todos os clientes" agora vê todos **da sua organização** (antes devolvia verdadeiro para qualquer id). Fecha a escrita cruzada em integrações de cliente (salvar/remover e callback da Shopify), que usavam esse check.
  - **Listas em `queries.ts`** (clientes, cargos, convites) ganharam filtro explícito de organização — o teste local com duas organizações mostrou o cliente da outra na lista `/clientes`.
  - Integração nova (manual e Shopify) grava `organizationId` explícito; o script `ads:sync` sai com erro se alguma organização falhar e loga via `log`.
- **Portão antes de criar a 2ª organização real**: leituras convertidas na 2b1/2b2 que usam `tenantDb` **sem** filtro explícito de organização (ex.: listas de tarefas em `task-service`) dependem do RLS da 2c para isolar. Regra mantida: **nenhuma organização além da Oxford em produção antes da 2c (RLS) e da 2e (default removido)**.
- **Fica para o lote de integrações (início da Fase 5)**: credenciais por organização (hoje bloqueadas fora da Oxford), `findShopOwner` global (uma loja só pode estar em uma agência e revela que está "em uso"), `saveIntegrationAction`/`removeIntegrationAction`/`shopify/store.ts` ainda com `db` cru (protegidos pelo `canAccessClient` corrigido).
- **Ainda legados e usados aqui**: `notification-service` (avisos gravados pelo DEFAULT Oxford; o destinatário é o id certo) — próximo lote.
- Verificado rodando o app localmente (build de produção, `ADS_MODE=sample`): chamados, onboarding, admin de onboarding e detalhe do cliente no interno; chamados, onboarding e desempenho no portal; o chamado de outra organização dá 404 nos dois lados e nenhum dado dela aparece; nenhum aviso de organização no log.

## 2b5 — restante do legado fora dos agentes

Saem do legado 20 arquivos; restam 14, todos em `src/lib/agents/` (vão na 2b6, junto com os agendadores dos agentes).

- **Notificações** (`notification-service`): `notifyUsers(organizationId, userIds, …)` exige a organização. Quem chama já sabe de qual agência é o evento (chamado, onboarding, agente), e o DEFAULT Oxford deixa de decidir por ele. A leitura (contador, lista, marcar lidas) recebe o usuário logado e filtra por usuário **e** organização.
- **Sessão** (`session.ts`): `users` é global e é lida via `systemDb`. Cargos e permissões são lidos em `withTenant(organização do usuário)`, com filtro explícito. Um vínculo com cargo de outra organização, que seria dado errado, não dá permissão.
- **Better Auth** (`auth.ts`) e **criação de conta** (`users.ts`) usam `systemDb`, porque as tabelas são globais. `createCredentialUser` aceita a organização da filiação: no convite vale a do convite; no bootstrap e no seed, a Oxford.
- **Admin de usuários**: `users` é global, então o RLS não protege essa tabela. A trava é a filiação: ativar, desativar, excluir e trocar cargos só valem para membros da organização do admin (`isMemberOf`). Duas outras regras:
  - "Último admin ativo" passa a contar só a organização.
  - Não se exclui conta que também pertence a outra organização.
- **Cargos**: só um cargo da organização pode ser editado, e só com permissões que existem no catálogo global.
- **Convites**: a busca pelo token é de sistema, porque quem abre o link ainda não tem organização. A criação e o aceite rodam na organização do convite: só entram cargos dela, a filiação nasce nela e os vínculos de cargo gravam com ela.
- **Head** (SOS e auditoria), **saúde da carteira** e **vendas × campanhas**: consultas com filtro explícito de organização. Abrir SOS ou auditoria em tarefa de outra organização não grava nada. Resolver um SOS virou UPDATE condicional: um só resolve, mesmo com dois cliques.
- **Chat interno**: leitura e escrita na organização do usuário. Mensagem, leitura e "lido até aqui" ficam na mesma transação. O selo de agente só aparece se o agente for da mesma organização.
- **Integrações do cliente** (salvar/remover) e **loja Shopify**: escrita em `withTenant` com filtro de organização. A busca da loja por domínio (OAuth e webhooks chegam sem organização) é de sistema, e cada linha encontrada é alterada na própria organização.
- **Credenciais globais da Oxford** (`ads/credentials.ts`): a tabela é acessada em `withTenant(OXFORD_ORG_ID)`, com filtro e insert explícitos. Quem chama já passou pela trava `usesOxfordConnections` (2b4).
- `DB_SISTEMA` ganhou `auth.ts`, `session.ts`, `users.ts`, `invitations.ts` e `shopify/store.ts`. Nos três últimos, `systemDb` só faz a busca sem organização (token, domínio, filiação); o resto usa `withTenant`.
- `listClients(organizationId?)`: o escopo (`listVisibleClients`) passa a organização do usuário, sem depender do contexto da requisição. `listCollaborators` e `getRoleWithPermissions` também ganharam filtro de organização.
- **Ajustes das revisões (2b5)**:
  - Ativar/desativar e trocar cargos também recusam conta que pertence a outra organização. Motivo: `users.is_active`/`is_admin` ainda valem para todas as filiações (até a 2e).
  - Abrir SOS em tarefa de outra organização agora responde erro, em vez de "ok" sem gravar.
  - O aceite do convite voltou à ordem antiga: o convite só é marcado como aceito depois de o admin ser promovido.
  - Filiação ausente: a migração 0025 copiou todos os usuários, e desde a 2b1 todo usuário novo nasce com filiação. Ninguém fica "não encontrado" nas ações de admin.
- **Pendências registradas (2b5)**:
  - O aceite do convite ainda não é uma transação só (usuário → cargos → admin → convite). Se falhar no meio, sobra conta sem cargos e o convite fica preso em "e-mail já existe". Já era assim antes; corrigir junto com a filiação como fonte de verdade (2e).
  - "Último admin" e exclusão ficam em consultas separadas. Dois admins excluindo um ao outro ao mesmo tempo poderiam zerar os admins. Já era assim; fechar com transação + `FOR UPDATE` na 2e.
  - E-mail e loja Shopify são únicos no sistema inteiro. Um admin descobre que um e-mail ou uma loja já existe em outra agência, e ninguém convida quem já tem conta em outra agência. Decidir na Fase 3 (cadastro de agências): convite para conta existente.
  - `ads/credentials.ts` não se protege sozinho. Depende de quem chama checar `usesOxfordConnections`. Na Fase 5 a credencial passa a receber a organização e falhar fechado.
  - Em `session.ts`, `users.ts`, `invitations.ts` e `shopify/store.ts` o lint libera `systemDb` no arquivo inteiro. Revisão humana: `systemDb` só nas buscas sem organização (token, domínio, filiação, contas).
- Verificado rodando o app localmente (build de produção, uma 2ª organização com cliente, tarefa, SOS, mensagem de chat e notificação):
  - Telas abertas: início, gestão, Head, chat, notificações, admin de usuários e de cargos, onboarding do cliente, e os resumos de notificações e de chat.
  - Nada da outra organização aparece.
  - O chat e o onboarding do cliente dela dão 404, 403 ou redirecionam.
  - Nenhum aviso de organização no log.

## 2b6 — agentes de IA (lista de legado vazia)

Saem do legado os 14 arquivos restantes de `src/lib/agents/`. A lista `eslint.db-legado.mjs` fica **vazia**, mas a regra continua ativa: nenhum arquivo pode voltar a importar `db` cru. Todo acesso ao banco agora passa por `withTenant`/`tenantDb` ou `systemDb`.

- **Telas do dono** (agentes, agendamentos, chaves de IA, documentos, memória, log de ações, atribuir tarefa a agente): rodam em `tenantDb`, ou seja, na organização do usuário logado. Toda consulta filtra `organization_id` e todo insert grava a org. Continua valendo o filtro por dono do agente. Agente, agendamento ou documento de outra organização simplesmente não existe para quem está na tela: dá lista vazia, 404 ou "não encontrado".
- **Execuções sem requisição** (cron de agendamentos, cron de tarefas de agente, chamada `@agente` no chat via `after()`) rodam dentro de `runAsOrg(org do agente ou da tarefa)`. Assim as ferramentas do agente, que usam `tenantDb`, acham a organização sem usuário logado. Os dois crons percorrem `listOperatingOrgIds()` até somar o lote global (`BATCH = 3`). A falha de uma organização não impede as outras.
- **Dono fora da organização do agente**: o agendamento é desligado e a tarefa falha, sem gastar a chave de IA. Isso só acontece com dado errado ou com o dono trocando de agência, e é verificado por `owner.organizationId === orgId`.
- **Documentos do cliente**: criar documento para cliente de outra organização é recusado.
- **Executor de ações em anúncios** (`actions/executor.ts`):
  - Travas, limites e log imutável rodam na organização do agente.
  - `pickIntegration(orgId, …)` só acha integração da própria organização.
  - O log de intenção "pendente" precisa ficar gravado mesmo se a transação de fora cair. Antes isso era feito com uma segunda conexão; agora usa `withTenant(orgId, fn, { independent: true })`, a única exceção consciente à regra "sem `withTenant` aninhado".
  - O desfazer confere dono e acesso ao cliente antes da transação. Dentro dela, relê o registro com trava e exige o mesmo dono e o mesmo cliente.
- **`flags.ts`**: os interruptores `agentsEnabled`/`actionsEnabled` saíram de `access.ts`, que os reexporta. Motivo: os serviços não devem puxar `next/navigation`, o que quebrava os testes. O comportamento não muda.
- **`task-service.ts`** (pendência da 2b2 adiantada): `createTask` e o registro de atividade da tarefa gravam `organizationId` explícito. Antes dependiam do DEFAULT Oxford, e uma tarefa de agente da org B registraria a atividade na Oxford.
- Verificado rodando o app localmente (build de produção, 2ª organização com agente, agendamento vencido e documento):
  - As telas de agentes, chaves de IA, chat de agentes e documentos da Oxford abrem e não mostram nada da outra organização.
  - O agente e os documentos do cliente da outra organização dão 404 ou redirecionam.
  - O cron percorreu as duas organizações. Na Oxford, registrou a execução (agente pausado, sem chamar a IA). Na outra, desligou a rotina porque o dono lá não tem permissão de agentes.
  - Nenhum aviso de organização no log.
- **Ajustes das revisões (2b6)**:
  - O desfazer abria a credencial da plataforma dentro da transação. Ler a credencial global da Oxford abre outro `withTenant`, o que é aninhamento: erro em modo estrito, aviso e conexão extra em produção. Agora integração e credencial são abertas antes da transação, e dentro dela o registro precisa ter a mesma plataforma e conta. Há teste do caso, e o teste de mutação o pega.
  - As ferramentas `ler_campanhas` e `plataforma_estado` recebem a organização do agente, em vez de deduzi-la do contexto, como já fazia o executor.
  - Conferido: a Oxford nasce com status `ativa` (migração 0025), então o filtro de status dos crons (`listOperatingOrgIds`) não a exclui. Os crons da 2b2/2b4 já usavam o mesmo filtro.
- **Pendências registradas (2b6)**:
  - Justiça entre organizações nos crons: o lote global é preenchido pelas organizações mais antigas primeiro. Uma agência com muitos vencidos pode atrasar as outras. Revisar quando houver a 2ª agência real (fila por organização, Inngest na Fase 4).
  - A opção `independent` de `withTenant` não tem trava automática: hoje só o executor a usa. Revisão humana até haver regra de lint. Cada ação de anúncio ocupa 2 conexões ao mesmo tempo. Com o lote de 3 do cron, isso cabe no pool, mas a concorrência deve ser revista se o lote crescer.
  - `saveMemory` grava pelo `agentId` sem reconferir a organização do agente. O único chamador usa o agente já carregado e o upsert não sobrescreve memória de outra org. É uma defesa a mais para a 2c (o RLS cobre).
  - Em `schedule-service`, conferir o dono e atualizar ainda são transações separadas, como antes. O update filtra por organização. Dá para juntar depois.
  - `users.organizationId` é uma só (a filiação principal). Dono de agente com conta em duas agências só opera agentes da principal.

## 2c — RLS (banco isola as organizações)

Migrações `0028_rls_papel_app` (custom, revisada à mão) e `0029_rls_politicas` (gerada do `schema.ts`). **Em produção nada muda nesta etapa**: o app continua conectando como dono das tabelas, e o dono não é filtrado pelo RLS. Quem passa a obedecer às políticas é o papel novo `oxfordos_app`, que o app só usa a partir da 2d.

- **Políticas**: as 42 tabelas da organização ganham `ENABLE ROW LEVEL SECURITY` e a política `isolamento_por_organizacao` (`USING` e `WITH CHECK`: `organization_id = nullif(current_setting('app.org_id', true), '')::uuid`). Sem organização marcada, ou com `''`, a comparação dá NULL: nenhuma linha visível e nenhuma gravação aceita (falha fechada). O `WITH CHECK` barra gravar ou mover linha para outra organização, inclusive o INSERT que cai no DEFAULT Oxford fora da Oxford. Vem do helper `tenantPolicy()` em `schema.ts`: tabela nova com `organizationIdColumn()` deve ganhar `tenantPolicy()` (o teste `rls.test.ts` acusa se faltar).
- **Tabelas globais** (`GLOBAL_TABLES`) ficam sem RLS, inclusive `organization_members`: é lida no login, antes de haver organização.
- **Papel `oxfordos_app`** (0028): criado `NOLOGIN NOBYPASSRLS`, sem superusuário, sem criar papel nem banco, e não é dono de nada. Tem só DML (`SELECT/INSERT/UPDATE/DELETE`) nas tabelas atuais e, por `ALTER DEFAULT PRIVILEGES`, nas que o papel das migrações criar depois. Não pode `UPDATE`/`DELETE` em `approval_log` e `agent_action_log` (além dos gatilhos que já barravam). A criação é idempotente: papéis valem para o cluster inteiro.
- **Buscas de sistema** (0028 + `lib/db/system.ts`): token de link e de sessão do portal, convite e loja Shopify chegam sem organização. Antes eram lidos por `systemDb`; sob RLS, o papel do app não veria nada. Agora são funções `SECURITY DEFINER` (rodam com o dono, que não é filtrado) que devolvem **só** a organização (na Shopify, organização, cliente e integração). O código relê o registro dentro de `withTenant(org)` com filtro de organização. `search_path` fixo, nomes qualificados e `EXECUTE` só para o papel do app, como a doc do PostgreSQL recomenda. `systemDb` agora só toca tabelas globais.
- **Por que sem `FORCE`** (desvio consciente do ADR-0001, que previa `ENABLE + FORCE`):
  - A doc do PostgreSQL diz que superusuários e papéis com `BYPASSRLS` sempre ignoram o RLS, e que o dono da tabela também ignora, salvo com `FORCE` (fonte: `doc/src/sgml/ddl.sgml`, seção *Row Security Policies*, REL_16_STABLE).
  - Com o app conectando como `oxfordos_app` (não dono, sem `BYPASSRLS`), o `FORCE` não acrescenta proteção.
  - Com `FORCE`, a conexão atual (dono) passaria a ser filtrada já no deploy da 2c. Ela não marca `app.org_id` em migrações, seeds e scripts, que então quebrariam. Em produção, o efeito dependeria de o dono no Neon ter `BYPASSRLS` efetivo: a doc do Neon diz que os papéis do Console pertencem a `neon_superuser`, que tem `BYPASSRLS`, mas a do PostgreSQL diz que atributos de papel não são herdados. É **ambíguo, a confirmar**, e sem `FORCE` a dúvida não importa.
  - As funções de sistema dependem disso: rodam como dono justamente para enxergar a linha.
- **Verificado**:
  - A suíte de integração inteira (80 testes) passa como dono e como `oxfordos_app`. O CI roda as duas.
  - Rodando como papel do app, o único ajuste foi a semeadura de um teste (`escopo.test.ts`), que gravava sem organização e passou a ser barrada pelo `WITH CHECK`, como esperado.
  - Smoke local com o app conectado como `oxfordos_app`, com o banco de smoke migrado de 0027 para 0029 em 63 ms e duas organizações:
    - abrem o link permanente e o temporário do portal (este de uso único), o convite válido (o inválido dá "inválido"), as telas internas e os crons de SLA e de agentes;
    - cliente da outra organização redireciona;
    - o log fica sem erros nem avisos.
- **Cuidados para o futuro** (da revisão de migrações):
  - Os privilégios padrão valem para tabelas criadas **pelo papel que roda a 0028**. As migrações devem continuar rodando sempre com o mesmo papel dono; há teste para isso.
  - Função `SECURITY DEFINER` nova nasce com `EXECUTE` para `PUBLIC` (padrão do PostgreSQL) e precisa do mesmo `REVOKE`/`GRANT` explícito.
  - Se um dia ligarem `FORCE`, as buscas de sistema passam a devolver vazio sem erro. O teste de schema acusa o `FORCE`.
  - O deploy aborta se não conseguir trava em 10 s (`lock_timeout`). Nesse caso o build falha, a versão anterior segue no ar e basta refazer o deploy.
- **Pendências da revisão de segurança (para a 2d)**:
  - Sem `FORCE`, qualquer conexão que sobre com o papel dono (scripts, `DATABASE_URL_UNPOOLED`) ignora o isolamento sem aviso. ~~Conferir em produção que o app roda como `oxfordos_app`~~ — feito na 2d: conferência na partida (`role-check.ts`) + passo 4 do runbook.
  - O ensaio no Neon deve confirmar que dono das funções = dono das tabelas = papel das migrações.
  - Smoke da 2d como `oxfordos_app` também nos callbacks e no webhook da Shopify, que não têm teste de integração.
  - O token da sessão do portal (`client_sessions.token`) é guardado em texto puro, enquanto o link permanente é hash. Isso vem de antes da 2c; hashear num PR futuro.
  - `getDeliverableWithLinks` (`deliverable-service`) não tem chamador. Avaliar remoção.
- **Desempenho**: a sessão do portal agora custa uma chamada de função + uma transação (antes, um SELECT). Aceitável no volume atual; rever se o portal crescer.

### Ensaio recomendado antes do merge da 2c (dono)

1. (Só leitura, na produção) No SQL Editor do Neon:
   - `select current_user;` mostra o papel do `DATABASE_URL` de produção.
   - `select distinct tableowner from pg_tables where schemaname = 'public';` deve ser **o mesmo papel**. Se for outro, me avise antes do merge, porque o "nada muda" depende disso.
   - `select rolname, rolcreaterole, rolbypassrls from pg_roles where rolname = current_user;` mostra se o papel pode criar papel; a 0028 precisa disso. A doc do Neon diz que sim, via `neon_superuser`; **a confirmar**.
2. Neon Console → **Branches** → *Create branch* a partir da produção (`ensaio-fase-2c`). Copie a connection string **direta** (sem `-pooler`).
3. No checkout deste PR: `time DATABASE_URL="<string da branch>" npm run db:migrate`. Anote o tempo e confira que não deu erro (sobretudo no `CREATE ROLE`).
4. No SQL Editor, na branch de ensaio:
   - `select count(*) from pg_class where relrowsecurity;` → 42;
   - `select rolname, rolcanlogin, rolbypassrls from pg_roles where rolname = 'oxfordos_app';` → `oxfordos_app | f | f`.
5. Opcional: aponte um `npm run dev` local para a branch de ensaio (mesmo `DATABASE_URL`, papel dono) e confira que login, portal e tarefas funcionam como antes.
6. Apague a branch de ensaio. O papel `oxfordos_app` é por branch no Neon (**a confirmar**); se ficar, não tem login e não faz nada.

### Rollback da 2c

- Reverter o deploy (Vercel → Instant Rollback) volta o código, mas **não desfaz as migrações**. Não precisa: com o app conectando como dono e sem `FORCE`, RLS e funções não mudam nada para o código antigo.
- O código antigo lê token por `systemDb` como dono, o que continua funcionando.
- Se algo inesperado aparecer, há uma saída de emergência por SQL, a aplicar só com revisão: `ALTER TABLE … DISABLE ROW LEVEL SECURITY` nas tabelas. Ela exige migração nova; nunca editar a 0028/0029.

## 2d — troca de conexão (o RLS passa a valer)

O código desta etapa **não muda nada sozinho**: sem a variável nova, o app conecta como antes. O isolamento passa a valer quando o dono cria `APP_DATABASE_URL` na Vercel (runbook abaixo).

- **`APP_DATABASE_URL`** (`src/db/connection-urls.ts`, usada por `src/db/index.ts`): quando existe, o app conecta com ela (papel `oxfordos_app`, pelo pooler); senão, com `DATABASE_URL`.
  - **Por que uma variável nova em vez de trocar `DATABASE_URL`:**
    - As migrações, o `drizzle-kit` e os scripts (seed, admin inicial) precisam do papel dono e continuam lendo `DATABASE_URL`/`DATABASE_URL_UNPOOLED` sem mudança.
    - Não mexe nas variáveis que a integração Neon criou. Se ela as gerencia ou sobrescreve, **a confirmar**; com a variável nova, isso não importa.
    - O rollback é apagar uma variável.
    - Dá para ligar primeiro só num preview.
- **Migrações recusam o papel do app** (`migrationDatabaseUrl`): se `DATABASE_URL`/`DATABASE_URL_UNPOOLED` apontarem para `oxfordos_app`, o build para com mensagem clara, sem mostrar a URL. Sem a trava, falharia no meio com "permission denied".
- **Conferência na partida** (`src/lib/db/role-check.ts`, chamada pelo `instrumentation.ts`, sem `await`):
  - Com `APP_DATABASE_URL` definida, consulta o papel da conexão.
  - Se ele for superusuário, tiver `BYPASSRLS` ou for dono das tabelas, o RLS não isolaria: registra `log.error` "Conexão do app ignora o RLS", que vai ao Sentry, e o app continua no ar (a Oxford não pode parar).
  - Se o papel for restrito, registra `log.info` "App conectado com papel restrito (RLS ativo)".
  - Só loga o nome do papel, nunca a URL ou a senha.
  - Também pega papel que herda a posse do dono (`pg_has_role`), espera no máximo 5 s pelo banco e avisa se `APP_DATABASE_URL` estiver definida mas vazia (o app cairia no dono). Falha ao carregar o módulo não impede a partida.
  - Atende à pendência da revisão de segurança da 2c.
- **Testes**: o modo `TEST_AS_APP_ROLE=true` agora usa o mesmo arranjo de produção: `DATABASE_URL` com o dono e `APP_DATABASE_URL` com o papel do app. Há testes de unidade da escolha de conexão e um teste de integração da conferência do papel, que roda nos dois modos.
- **Verificado localmente**:
  - Com `DATABASE_URL`=dono e `APP_DATABASE_URL`=`oxfordos_app`, abriram o portal (link permanente), o login, as telas internas e o cron de agentes.
  - O Postgres mostrou as conexões do app como `oxfordos_app`, e o log trouxe "papel restrito".
  - Com `APP_DATABASE_URL` apontando para o dono, o app seguiu no ar e registrou o erro, com os motivos superusuário, BYPASSRLS e dono.
  - A migração com o papel do app parou com a mensagem esperada.
- **Fontes**:
  - Neon, `content/docs/manage/roles.md` (repositório `neondatabase/website`):
    - papéis são por branch e copiados para branches filhas;
    - papel criado por SQL não ganha `neon_superuser`;
    - senha só em texto puro, com entropia mínima de 60 bits;
    - fluxo "Create a restricted role without exposing its password" e "Set a first password on a role created with SQL";
    - senha definida por SQL fica em `pg_stat_statements` e no histórico do SQL Editor.
  - Vercel (docs "Manage environment variables across environments" e "Managing environment variables"):
    - variável por ambiente, e a de Preview pode valer só para um branch;
    - mudança só vale após novo deploy.
  - Instant Rollback aponta o tráfego para um deploy anterior sem rebuild.

### Runbook da 2d (dono) — fazer só depois da 2c em produção

Pré-requisito: a stack até a 2c mesclada e publicada, com o log do build mostrando "Migrações aplicadas", e a 2d mesclada (sem a variável, nada muda). Não invente nem cole a senha em chat, ticket ou commit: ela vai só para o gerenciador de senhas e para a variável da Vercel.

**A. Ensaio numa branch do Neon (recomendado)**
1. Neon Console → **Branches** → *Create branch* a partir da produção (`ensaio-fase-2d`). Os papéis, inclusive `oxfordos_app`, são copiados para a branch filha.
2. Conectado à branch com o papel dono, de preferência pelo `psql` com o histórico desligado (`HISTFILE=/dev/null psql "<string direta do dono>"`), rode:
   - `ALTER ROLE oxfordos_app WITH PASSWORD '<senha temporária forte>';` — o papel segue sem login. Use 16+ caracteres com maiúsculas, minúsculas, números e símbolos; o Neon recusa senha fraca.
   - `GRANT CONNECT ON DATABASE <nome do banco> TO oxfordos_app;` — o exemplo da doc do Neon inclui esse passo.

   Pelo SQL Editor também funciona, mas ele guarda o comando no histórico, e o `pg_stat_statements` também registra a senha (doc do Neon). Como a senha temporária é trocada no passo 3, os registros ficam só com uma senha que já não vale (raciocínio meu, não está na doc). Não use o `\password` do psql: o Neon recusa senha em hash.
3. Console → **Roles** → `oxfordos_app` → **Reset password**. O Neon gera a senha real, que nunca passa por SQL. Guarde-a no gerenciador de senhas.
4. `ALTER ROLE oxfordos_app LOGIN;`
5. Console → **Connect** → branch de ensaio, papel `oxfordos_app`, **pooled** (host com `-pooler`) → copie a string.
6. Na sua máquina, no checkout da 2d, rode `npm run dev` com `DATABASE_URL` = string **direta do dono** na branch e `APP_DATABASE_URL` = string do passo 5, passadas no comando e não gravadas no `.env`.
   - No terminal deve aparecer "App conectado com papel restrito (RLS ativo)".
   - Navegue: login, tarefas, um cliente, o portal (link de um contato).
   - Isso confirma o que falta confirmar: papel criado por SQL entrando pelo pooler.
7. Apague a branch de ensaio.

**B. Produção**
1. Repita os passos A2–A5 na branch de **produção**. A troca de senha vale só para a branch em que é feita.
2. **Canário em preview.** Vercel → Settings → Environment Variables → `APP_DATABASE_URL` = string pooled do `oxfordos_app`, marcada como *Sensitive*, ambiente **Preview**, só o branch da 2d. Refaça o deploy desse preview e confira o mesmo roteiro do A6 e o log de runtime.
   - O preview usa o banco de produção, como já acontece hoje, e grava dados reais: use dados de teste.
3. **Produção.** Adicione `APP_DATABASE_URL` no ambiente **Production** (*Sensitive*) e faça **Redeploy** do último deploy de produção.
4. Conferir:
   - nos logs de runtime da Vercel, "App conectado com papel restrito (RLS ativo)", sem "Conexão do app ignora o RLS";
   - no SQL Editor, `select usename, count(*) from pg_stat_activity where datname = current_database() group by 1;` deve listar `oxfordos_app`. A doc do Neon diz que o PgBouncer mantém um pool por usuário e banco, então as conexões do pooler devem aparecer com o papel do app; **a confirmar** no ensaio;
   - no uso real, login, tarefas, portal, chamados, e o próximo cron (agentes, avisos) rodando sem erro.
5. Acompanhar por 24 h no Sentry/logs: erro com código `42501` ("row-level security" ou "permission denied") indica caminho que acessa dado sem marcar a organização. Se aparecer, faça o rollback e me mande o trecho do log, sem dados de cliente.

**Rollback da 2d**
- **Imediato:** Vercel → Deployments → *Instant Rollback* para o deploy anterior à variável. Ele não refaz o build. Que o deploy antigo continue com as variáveis do seu build é dedução (a doc diz que mudança de variável só vale em novo deploy): **a confirmar**.
- **Definitivo, e sem dúvida:** apague `APP_DATABASE_URL` em Production e faça Redeploy. O app volta ao papel dono, exatamente como antes da 2d. Não precisa mexer no banco.
- Senha vazada: Console → Reset password do `oxfordos_app`, atualize a variável e faça Redeploy. As conexões já abertas pelo pooler só caem quando fecham ou com restart do compute (doc do Neon).

### Cuidados depois da 2d
- **`.env` local**: não coloque `APP_DATABASE_URL` no `.env` usado pelos scripts (`db:seed`, `db:bootstrap-admin`, `db:demo`). Eles gravam sem organização e precisam do dono. Com o papel do app, falham no `WITH CHECK`, o que é falha fechada, não vazamento.
- A partir daqui, **toda consulta nova precisa marcar a organização** (`withTenant`/`tenantDb`). Sem isso, ela volta vazia ou falha em produção. O CI já roda a suíte como `oxfordos_app`.

## 2e — contrair: o default deixa de ser a Oxford

Migrações `0030_limites_de_trava` (custom: `SET LOCAL lock_timeout = '3s'` e `statement_timeout = '60s'`) e `0031_default_org_do_contexto` (gerada do `schema.ts`). É o passo 8 do ADR-0003.

- **O que muda**: em todas as 42 tabelas da organização, o default de `organization_id` deixa de ser a Oxford fixa e passa a ser `nullif(current_setting('app.org_id', true), '')::uuid`, a organização marcada na transação por `withTenant`.
  - Insert **dentro** de `withTenant` que esqueça a org grava na org da transação (antes caía na Oxford). Para a Oxford, o resultado é o mesmo.
  - Insert **fora** de qualquer organização marcada falha: como dono, pelo NOT NULL (`23502`); como `oxfordos_app`, antes disso pelo `WITH CHECK` do RLS (`42501`). Falha fechada, não grava em silêncio na Oxford.
  - Linhas existentes não mudam. Trocar o default só altera o catálogo, sem reescrever tabela.
- **Por que os limites de trava**: cada `ALTER ... SET DEFAULT` pega uma trava exclusiva (`ACCESS EXCLUSIVE`) na tabela e a **mantém até o commit** da transação, então as 42 travas se acumulam até o fim. Enquanto o ALTER espera uma trava, o app enfileira atrás dele; por isso a espera máxima é curta (`lock_timeout` de 3s).
  - Conferido no código do Drizzle (`drizzle-orm/pg-core/dialect.js`, `migrate`): as migrações pendentes rodam numa só transação, então o `SET LOCAL` da 0030 vale para a 0031. Pelo mesmo motivo, dividir a 0031 em vários arquivos não encurtaria as travas.
  - Estourou: a transação desfaz tudo, o build falha, a versão anterior continua no ar, e basta refazer o deploy.
  - Risco aceito (hipótese, não reproduzido): uma transação do app que toque duas tabelas em ordem diferente da migração pode dar deadlock; o Postgres aborta uma das duas em ~1s (`deadlock_timeout`), e pode ser a do app (um erro isolado). A janela é de milissegundos (43 ms no smoke local); o ensaio no Neon mede o tempo real.
- **Verificar antes que nenhum insert dependa do default** (exigência do ADR-0003):
  - A suíte de integração inteira foi rodada como dono com o default novo. Insert fora de contexto falharia, e nenhum caminho do app falhou.
  - Só caíram 4 fixtures de teste em SQL puro, que gravavam sem organização; foram corrigidas.
  - Como `oxfordos_app`, insert fora de contexto já falhava desde a 2c (`WITH CHECK`).
- **Scripts** (`db:seed`, `db:bootstrap-admin`, `db:demo`): gravam cargos, permissões de cargo, cargos de usuário, cliente e tarefas sem organização. Agora gravam a Oxford explícita e filtram os cargos por organização.
  - O seed (inclusive rodado duas vezes) e o admin inicial foram executados num banco local migrado até a 0031.
  - O `db:demo` foi conferido só nos tipos: rodá-lo é bloqueado pelas regras desta sessão.
- **Credenciais globais** (`ads/credentials.ts`): o upsert passa a mirar o índice único `(organization_id, platform)` da 0027, e não a chave primária só em `platform`. Assim a chave antiga pode sair no próximo contrair (2f) sem quebrar o código no ar.
- **Compatibilidade no deploy**: enquanto a 0031 aplica, o código anterior (2d) continua atendendo. Ele grava dentro de `withTenant`, então o default novo lhe dá a mesma org de antes. Nada no app grava fora de contexto, segundo os testes.
- **Verificado**:
  - Integração com 84 testes, como dono e como `oxfordos_app`.
  - Teste de catálogo: toda tabela da organização tem o default da transação, nunca a Oxford fixa. O teste de mutação (tirar um ALTER da 0031) é pego.
  - Smoke local nos dois modos: portal (link permanente e temporário), login, telas, crons, sessões gravadas na organização certa, sem erros.
  - O banco de smoke migrou de 0029 para 0031 em 43 ms.

### Ensaio recomendado antes do merge da 2e (dono)
1. Neon → *Create branch* da produção (`ensaio-fase-2e`), com a 2d já aplicada. Copie a string **direta** do dono.
2. `time DATABASE_URL="<string direta>" npm run db:migrate` no checkout da 2e. Anote o tempo e confira que não houve erro de `lock_timeout`.
3. No SQL Editor da branch:
   - `select count(*) from information_schema.columns where table_schema='public' and column_name='organization_id' and column_default like '%app.org_id%';` → 42;
   - `insert into clients (name) values ('teste');` → deve **falhar** com "null value in column organization_id" (`23502`; o SQL Editor entra como dono — pelo papel do app seria o RLS, `42501`).
4. Apague a branch.

### Rollback da 2e
- Reverter o deploy volta o código. O código anterior grava dentro de `withTenant` e funciona com o default novo.
- Se for preciso voltar o default constante, só com **migração nova** (`SET DEFAULT '<id da Oxford>'`), nunca editando a 0031 (ADR-0003, tabela de rollback). Não deve ser necessário.
- Depois do deploy, observe os logs (Vercel/Sentry) por `23502` ou `42501`: seria um insert fora de `withTenant`/`runAsOrg` num caminho que os testes não cobrem. É a falha fechada desejada (antes gravaria na Oxford em silêncio); corrija o caminho para informar a org, sem voltar o default.

### Ficou para a 2f (feito, ver abaixo)
- Apagar os únicos globais `roles.key` e a chave primária `platform_credentials(platform)`, trocando-a por `(organization_id, platform)`. Precisa de outra etapa porque o código no ar durante o deploy ainda usa o alvo antigo (expandir → migrar → contrair). Sem isso, uma 2ª agência não consegue ter cargos com as mesmas chaves.
- Filiação como fonte de verdade de admin/ativo por organização (`organization_members`), em vez de `users.is_admin/is_active`. No mesmo passo: aceite de convite numa transação só e "último admin" com `FOR UPDATE`.
- Tirar o fallback de `currentOrgId` (`lib/tenant-context.ts`) que, sem contexto e fora do modo estrito, usa a Oxford com aviso no log: desde a 2e é o único caminho que ainda cai na Oxford por omissão. Antes, conferir nos logs de produção que o aviso "operação sem organização no contexto" não aparece.

## 2f — contrair: filiação como fonte e fim dos únicos globais

Migrações `0032_filiacao_e_chave_credencial` (custom) e `0033_contrai_unicos_globais` (gerada do `schema.ts`). Encerra o contrair da Fase 2.

- **0032**, nesta ordem:
  1. Limites de trava (`lock_timeout` 3s, `statement_timeout` 60s), que valem também para a 0033: as pendentes rodam numa só transação.
  2. Cria na Oxford a filiação que faltar e copia `is_admin`/`is_active` de `users` onde estiver diferente. Até a 2e, `users` era a fonte: quem estava desativado continua desativado.
  3. Apaga a chave primária antiga de `platform_credentials`. O drizzle-kit não gera esse `DROP`: deixa comentado na 0033 e pede para fazer à mão.
- **0033**: apaga `roles_key_unique` e o índice `platform_credentials_org_platform_idx`; cria a chave primária `(organization_id, platform)`. Agora duas agências podem ter o cargo `ceo` e a própria conexão da Meta.
- **Filiação é a fonte de verdade** (`lib/org-members.ts`): admin e ativo valem **por organização**, lidos de `organization_members` numa consulta só (antes eram duas).
  - Sem filiação não há acesso, e nenhuma é criada. Antes ela era recriada na Oxford, o que com várias agências daria acesso à errada.
  - Rotinas de agentes conferem o dono na organização do agente, não em "alguma" organização.
  - `users.is_admin/is_active` viram **cópia legada só para o rollback**, sempre a mais restritiva: `true` só se valer em todas as organizações da pessoa. O lint barra a leitura de `users.isAdmin`/`users.isActive` (ajuda, não garantia: não vê alias nem SQL cru). As colunas saem na Fase 7.
- **Mudanças de equipe com trava** (`lockTeam`): ativar, desativar, trocar cargos e excluir acontecem numa transação que trava a linha da organização. Sem isso, dois admins que se rebaixam ao mesmo tempo passariam os dois pela checagem e a agência ficaria sem admin.
  - A trava é `FOR NO KEY UPDATE`, e não o `FOR UPDATE` previsto na 2e: todo insert do app faz `FOR KEY SHARE` na organização (chave estrangeira), que o `FOR UPDATE` bloquearia. Há teste para os dois lados.
  - Trocar os cargos do único admin agora é recusado com mensagem na tela.
- **Aceite de convite numa transação só**: usuário, filiação, senha, cargos e "convite usado" entram juntos ou não entram. O convite é travado, então dois cliques criam uma conta só.
- **Fallback para a Oxford** (`currentOrgId`): **mantido só enquanto a Oxford for a única organização**. Com qualquer outra cadastrada, operação sem organização falha. Não dava para remover já: a condição era conferir os logs de produção, e a Fase 2 ainda não está em produção. Quando o aviso `operação sem organização no contexto` não aparecer nos logs, o dono liga `TENANT_STRICT=true`, e o caminho pode sair do código.
- **Fontes no repositório** (commit separado): Manrope e Prata deixam de ser baixadas do Google durante o build. Um preview da 2e falhou por esse download; bloqueando só `fonts.gstatic.com` localmente, o erro foi idêntico. Arquivos do Fontsource (licença OFL ao lado), só o subconjunto latino: letras fora dele (ex.: "ł") usam a fonte do sistema.

### Verificado
- Integração com 96 testes, como dono e como `oxfordos_app`. Teste de mutação: tirar a trava, trocá-la por `FOR UPDATE`, tirar a ressincronização, aceitar o convite fora da transação, voltar a ler `users` ou soltar o fallback faz `filiacao.test.ts` falhar.
- **Código da 2e sobre o banco da 2f** (o que acontece durante o deploy e num rollback): salvar conexão duas vezes, abrir sessão de admin, convidar, aceitar e desativar funcionam.
- Navegador, nos dois modos: 25 telas internas, convite → conta → troca de cargo → desativar → reativar → excluir, proteção do único admin, pessoa sem filiação vai ao login sem laço, portal, crons e fontes sem pedido ao Google.
- O banco de smoke migrou de 0031 para 0033 em 38 ms (banco pequeno; o ensaio no Neon mede o real).

### Ensaio recomendado antes do merge da 2f (dono)
1. Neon → *Create branch* da produção (`ensaio-fase-2f`), com a 2e já aplicada. Copie a string **direta** do dono.
2. No SQL Editor da branch, **antes** de migrar: `select user_id, count(*) from organization_members group by 1 having count(*) > 1;` → nenhuma linha (a 0032 copia `users` para todas as filiações da pessoa, e só a Oxford deveria existir).
3. `time DATABASE_URL="<string direta>" npm run db:migrate` no checkout da 2f. Anote o tempo.
4. Confira no SQL Editor:
   - `select count(*) from users u left join organization_members m on m.user_id = u.id where m.user_id is null or m.is_admin <> u.is_admin or m.is_active <> u.is_active;` → 0;
   - `select conname from pg_constraint where conrelid in ('roles'::regclass, 'platform_credentials'::regclass) and contype in ('p','u');` → `roles_pkey` e `platform_credentials_organization_id_platform_pk`.
5. Apague a branch.

### Rollback da 2f
- Reverter o deploy volta o código da 2e, que funciona com o banco da 2f (testado). A cópia em `users` está em dia.
- **Limite**: isso vale enquanto cada pessoa pertencer a **uma** organização. A 2e copia `users` para todas as filiações; com alguém em duas agências, voltar misturaria os acessos. Depois da segunda agência, corrija para a frente, sem voltar.
- As constraints antigas só voltam com migração nova, e só se não houver chave repetida entre agências.

### Ordem de deploy
Um sub-PR por deploy, cada um só depois do anterior estar no ar. **Nenhuma agência além da Oxford antes da 2f em produção.**

## Testes

`tests/integration/filiacao.test.ts` (2f): migração corrige filiação defasada sem reativar ninguém e cria a ausente; a sessão obedece à filiação, não à cópia em `users`; sem filiação, sem acesso; pessoa em duas organizações com admin/ativo por organização; troca de cargos atômica; último admin protegido em desativar, trocar cargo e excluir, inclusive em mudanças simultâneas; convite com falha no meio e com aceites simultâneos; toda unicidade sem `organization_id` está numa lista justificada (índice global novo faz o teste falhar); o fallback só vale com a Oxford sozinha.

`tests/integration/organizacoes.test.ts` monta o banco como era antes (migrações 0000–0023), com dados (inclusive nos logs imutáveis), aplica as novas e confere: Oxford criada, membros copiados, toda linha com a Oxford, coluna NOT NULL + FK em toda tabela tenant, inserção "à moda antiga" vai para a Oxford, logs continuam imutáveis, o SQL de dados da 0025 roda duas vezes sem mudar nada (teste confirmado: sem `ON CONFLICT` ele falha) e todo nome em `GLOBAL_TABLES` existe no schema.

`tests/integration/tenant.test.ts` (2b1): `withTenant` marca a org só dentro da transação e não vaza para outras conexões do pool, desfaz tudo em erro, recusa id inválido; usuário novo nasce membro; chave de cargo repetida na mesma organização é barrada.

`tests/integration/tenant-contexto.test.ts` (2b2): sem organização → erro (falha fechada); `runAsOrg`; `withTenant` aninhado → erro; listas de pessoas só com membros da org atual (org B não vê Oxford e vice-versa); recorrência cria a ocorrência na org do modelo.

`tests/integration/portal.test.ts` (2b3): link abre sessão na org do contato e a sessão devolve a org certa; link temporário é de uso único; entregável criado/enviado pela agência B nasce na B (e colaborador de outra org não envia); cliente da B só lista os próprios entregáveis; decisão sobre entregável de outro cliente/org não grava nada; log de aprovação e atividade nascem na B; histórico filtrado por org.

`tests/integration/tenant-servicos.test.ts` (2b4): chamado da B nasce na B e avisa só os admins da B; listagem/leitura/mensagem não cruzam organização nem cliente; criar chamado com cliente de outra org falha sem gravar; aviso de prazo por organização (e idempotente); métricas personalizadas por org; sincronização (modo exemplo, sem API real) grava na org da integração e recusa outra org/cliente; onboarding usa o modelo da própria org e o portal só vê o seu.

`tests/integration/tenant-legado.test.ts` (2b5): cargo de outra organização não dá permissão na sessão; notificações gravadas e lidas só na org; chat não lê, escreve nem apaga em cliente de outra org; admin não ativa, desativa nem exclui membro de outra org, e "último admin" conta só a org; convite só leva cargos da org e o aceite filia nela; SOS e auditoria recusam tarefa de outra org; saúde da carteira e vendas só da org; credencial global gravada como da Oxford. Teste de mutação: tirar a trava de filiação ou o filtro de org dos cargos faz o teste falhar.

`tests/integration/tenant-agentes.test.ts` (2b6): dono só lista e abre agentes da própria org (linha de outra org com o mesmo dono não aparece); criar agente não vincula cliente de outra org; documentos gravados (com versões) na org, e cliente de outra org some; tela de agendamentos não lista, apaga nem executa os de outra org; cron de agendamentos percorre as orgs e grava cada execução na sua; dono fora da org do agente desliga a rotina; tarefa de agente cruzada recusada e cron de tarefas grava execução e atividade na org da tarefa; integração e desfazer de ação ficam na org; `withTenant` independente grava mesmo se a transação de fora desfizer, e aninhar sem a opção continua barrado. Nenhuma chamada a IA ou plataforma de anúncios. Teste de mutação: tirar o filtro de org de `pickIntegration`, a checagem de cliente em `writeDocument` ou a do dono em `executeSchedule` faz o teste falhar.

`tests/integration/rls.test.ts` (2c), conectando direto como `oxfordos_app`:
- toda tabela fora de `GLOBAL_TABLES` tem `organization_id`, RLS ligado, sem `FORCE` e a política; as globais ficam sem RLS e sem política;
- o papel não é superusuário, não tem `BYPASSRLS` nem é dono de tabela;
- sem org (ausente ou `''`) não vê nem grava; com a org, vê e altera só as linhas dela (UPDATE/DELETE em outra org afetam 0 linhas);
- `WITH CHECK` barra inserir com outra org e mover a linha; desde a 2e, insert sem org dentro da org B grava na B;
- (2e) toda tabela da organização tem o default da transação, nunca a Oxford fixa, e sem org o insert é recusado (`42501`);
- a cascata de FK funciona;
- as funções de sistema devolvem a org sem contexto, só o papel executa e todas são `SECURITY DEFINER`;
- sem UPDATE/DELETE nos logs imutáveis, sem DDL;
- a 0028 roda de novo sem erro.

Teste de mutação: tirar o `ENABLE` de `clients` na 0029 ou o `REVOKE` dos logs na 0028 faz 5 testes falharem.

O modo `TEST_AS_APP_ROLE=true` (`tests/helpers/test-db.ts`) conecta o `db` do app como `oxfordos_app` e roda a suíte inteira sob RLS.

Quem pega tabela tenant esquecida: este teste (tabela no schema sem a coluna no banco) + o passo do CI que compara schema × migrações (coluna na migração sem `organizationIdColumn()` no schema).

## Pendências conhecidas (vão para 2b em diante)

- ~~Para a 2c (RLS): falhar fechado com `app.org_id` ausente ou `''`~~ — feito na 2c (`nullif`, coberto em `rls.test.ts`). Consulta com `db` global dentro de `withTenant` (em vez de `tx`) usa outra conexão, sem a org: sob o papel do app não enxerga nada (falha fechada, não vaza).
- ~~Para a 2d: trocar a conexão do app mantendo as migrações no dono~~ — feito na 2d com `APP_DATABASE_URL`. Falta o dono executar o runbook (papel do SQL entrando pelo pooler: **a confirmar** no ensaio).
- ~~**Custo**: `loadUserById` faz um SELECT a mais (filiação)~~ — resolvido na 2f (JOIN).

- ~~**Filiação defasada**~~ — resolvida na 2f (0032 ressincroniza; a filiação é a fonte). Histórico: depois da 2a, `users.is_admin`/`is_active` continuam sendo a fonte de verdade; usuários novos não ganham linha em `organization_members` e promoções/desativações não são copiadas. Nada lê essa tabela ainda. Na 2b, **antes** de trocar a leitura: gravar a filiação junto com o usuário (escrita dupla) e ressincronizar com `ON CONFLICT DO UPDATE` (não só ignorar), para um desativado não voltar ativo. Na 2e, uma só fonte de verdade.
- **Default Oxford**: resolvido na 2e (default = org da transação; sem contexto, o insert falha). A regra "nenhuma organização além da Oxford em produção antes da 2e" continua valendo até a 2e estar no ar.
- ~~**Unicidades globais**~~ — resolvidas na 2f. Histórico: `roles.key` e `platform_credentials.platform` viram `unique(organization_id, …)` na 2b (ajustando os `onConflict` dos seeds). Tokens (`invitations`, `client_magic_links`, `client_sessions`, `users.email`) continuam únicos globais de propósito, mas sob RLS a busca por token precisa do caminho de sistema.
- **Mesma org entre pai e filho:** a FK simples não impede `tasks.client_id` apontar para cliente de outra org. Avaliar FK composta `(organization_id, id)` nas relações críticas ou teste de consistência na 2c.
- ~~**Último admin**~~ — resolvido na 2f, com trava por organização.
- **Pessoa em duas agências** (Fase 6, cadastro de agências): o modelo já aceita, mas falta a tela. Convidar um e-mail que já tem conta é recusado, e o login entra na filiação ativa mais antiga (não há seletor).
- **Organização suspensa ou cancelada**: os crons já a ignoram, mas os membros ainda conseguem entrar. Barrar no login junto com a gestão de agências.
- **Responsável vindo do formulário**: gerente do cliente (`pmId`) e responsável da tarefa (`assigneeId`) ainda não são conferidos como membros da organização. A equipe do cliente já é (`setClientTeam`). Fechar antes da segunda agência.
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
