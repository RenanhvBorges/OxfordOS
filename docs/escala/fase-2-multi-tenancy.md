# Fase 2 — Multi-tenancy de dados

> Base: ADR-0001 (tenancy e RLS) e ADR-0003 (migração sem downtime), no PR da Fase 0. Entregue em sub-PRs; cada um vai para produção antes do próximo.

| Sub-PR | Conteúdo | Muda comportamento? |
|---|---|---|
| **2a — expandir** (este) | `organizations`, `organization_members`, org Oxford com id fixo, `organization_id` (default Oxford) + FK em 42 tabelas | Não |
| 2b1 — fundação | `withTenant`, `systemDb`, organização no usuário logado, filiação em espelho, lint contra `db` cru (com lista de legado), índices únicos por org | Não |
| 2b2… — refatoração por domínio | trocar `db` por `withTenant`/`systemDb` em lotes (tarefas, clientes, portal, chat, agentes, ads) e esvaziar a lista de legado | Não para a Oxford |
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

## 2b1 — fundação no código

- **`src/lib/db/tenant.ts` — `withTenant(orgId, tx => …)`**: abre transação e marca `app.org_id` com `set_config(..., true)` (só vale na transação; exigência do pooler do Neon). Sem RLS ainda, não muda nada. Regra: transação curta, nunca chamar API externa dentro.
- **`src/lib/db/system.ts` — `systemDb`**: acesso sem organização, só para autenticação, resolução de token, filiação, catálogo global e laços de cron.
- **`CurrentUser.organizationId`** (`lib/session.ts`): vem de `organization_members`. Hoje sempre Oxford. Escolha entre várias orgs fica para o cadastro de agências.
- **Filiação em espelho** (`lib/org-members.ts`): `users.is_admin/is_active` seguem como fonte de verdade; criar usuário grava a filiação na mesma transação; mudar admin/ativo copia para a filiação; no login, filiação ausente é recriada e divergente é corrigida. Por isso não houve migração de ressincronização.
- **Lint** (`eslint.config.mjs`): qualquer import de `@/db` (nomeado, namespace, relativo `../db`, `@/db/index` ou `import()` dinâmico) é erro fora de `src/lib/db/` e `src/db/`, exceto nos arquivos de `eslint.db-legado.mjs` (53 na 2b1; vazia desde a 2b6). `systemDb` só nos arquivos de `DB_SISTEMA` (lista em `eslint.config.mjs`: filiação, autenticação, portal, convites e loja Shopify por domínio). Cada lote da refatoração removeu arquivos do legado; a lista ficou vazia na 2b6. O lint é ajuda, não garantia: quem isola de verdade é o RLS (2c).
- **`0027_unicos_por_org.sql`** (gerada): índices únicos `(organization_id, key)` em `roles` e `(organization_id, platform)` em `platform_credentials`. Os únicos globais antigos **continuam** até a 2e, para o código no ar durante o deploy não quebrar (`ON CONFLICT (platform)` precisa deles). Tabelas pequenas: lock curto. Ela não repete o `lock_timeout` da 0025 (migração gerada não é editada à mão): indo ao ar junto com a 0024–0026 herda os limites; sozinha, o risco é só esperar um lock nessas duas tabelas minúsculas.

## 2b2 — tarefas e clientes

- **`src/lib/tenant-context.ts`**: `tenantDb(tx => …)` usa a organização do contexto — `runAsOrg(orgId, fn)` (rotinas sem requisição) ou o usuário logado. Sem organização: erro nos testes (`TENANT_STRICT=true`); em produção, até a 2c, aviso `operação sem organização no contexto` + Oxford, para a Oxford não parar por um caminho ainda não migrado (mesma garantia que o DEFAULT da coluna já dá). **Meta: zero desses avisos nos logs antes da 2c.**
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

## Testes

`tests/integration/organizacoes.test.ts` monta o banco como era antes (migrações 0000–0023), com dados (inclusive nos logs imutáveis), aplica as novas e confere: Oxford criada, membros copiados, toda linha com a Oxford, coluna NOT NULL + FK em toda tabela tenant, inserção "à moda antiga" vai para a Oxford, logs continuam imutáveis, o SQL de dados da 0025 roda duas vezes sem mudar nada (teste confirmado: sem `ON CONFLICT` ele falha) e todo nome em `GLOBAL_TABLES` existe no schema.

`tests/integration/tenant.test.ts` (2b1): `withTenant` marca a org só dentro da transação e não vaza para outras conexões do pool, desfaz tudo em erro, recusa id inválido; usuário novo nasce membro; filiação ausente/divergente é corrigida (desativado não fica ativo); espelho de flags; índices por org.

`tests/integration/tenant-contexto.test.ts` (2b2): sem organização → erro (falha fechada); `runAsOrg`; `withTenant` aninhado → erro; listas de pessoas só com membros da org atual (org B não vê Oxford e vice-versa); recorrência cria a ocorrência na org do modelo.

`tests/integration/portal.test.ts` (2b3): link abre sessão na org do contato e a sessão devolve a org certa; link temporário é de uso único; entregável criado/enviado pela agência B nasce na B (e colaborador de outra org não envia); cliente da B só lista os próprios entregáveis; decisão sobre entregável de outro cliente/org não grava nada; log de aprovação e atividade nascem na B; histórico filtrado por org.

`tests/integration/tenant-servicos.test.ts` (2b4): chamado da B nasce na B e avisa só os admins da B; listagem/leitura/mensagem não cruzam organização nem cliente; criar chamado com cliente de outra org falha sem gravar; aviso de prazo por organização (e idempotente); métricas personalizadas por org; sincronização (modo exemplo, sem API real) grava na org da integração e recusa outra org/cliente; onboarding usa o modelo da própria org e o portal só vê o seu.

`tests/integration/tenant-legado.test.ts` (2b5): cargo de outra organização não dá permissão na sessão; notificações gravadas e lidas só na org; chat não lê, escreve nem apaga em cliente de outra org; admin não ativa, desativa nem exclui membro de outra org, e "último admin" conta só a org; convite só leva cargos da org e o aceite filia nela; SOS e auditoria recusam tarefa de outra org; saúde da carteira e vendas só da org; credencial global gravada como da Oxford. Teste de mutação: tirar a trava de filiação ou o filtro de org dos cargos faz o teste falhar.

`tests/integration/tenant-agentes.test.ts` (2b6): dono só lista e abre agentes da própria org (linha de outra org com o mesmo dono não aparece); criar agente não vincula cliente de outra org; documentos gravados (com versões) na org, e cliente de outra org some; tela de agendamentos não lista, apaga nem executa os de outra org; cron de agendamentos percorre as orgs e grava cada execução na sua; dono fora da org do agente desliga a rotina; tarefa de agente cruzada recusada e cron de tarefas grava execução e atividade na org da tarefa; integração e desfazer de ação ficam na org; `withTenant` independente grava mesmo se a transação de fora desfizer, e aninhar sem a opção continua barrado. Nenhuma chamada a IA ou plataforma de anúncios. Teste de mutação: tirar o filtro de org de `pickIntegration`, a checagem de cliente em `writeDocument` ou a do dono em `executeSchedule` faz o teste falhar.

Quem pega tabela tenant esquecida: este teste (tabela no schema sem a coluna no banco) + o passo do CI que compara schema × migrações (coluna na migração sem `organizationIdColumn()` no schema).

## Pendências conhecidas (vão para 2b em diante)

- **Para a 2c (RLS)**: depois de `set_config(..., true)` a conexão devolve `''` (não `NULL`) para `app.org_id`; a política tem de falhar fechada nos dois casos (`nullif(current_setting('app.org_id', true), '')::uuid`) e o teste deve cobrir vazio e ausente. Também testar que consulta com `db` global dentro de `withTenant` (em vez de `tx`) não enxerga nada.
- **Custo**: `loadUserById` faz um SELECT a mais (filiação). Com `cache()` é uma vez por request; nos agentes, a cada chamada. Juntar num JOIN na refatoração, se o custo aparecer.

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
