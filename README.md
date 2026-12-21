# OxfordOS

Sistema de gestão interna e portal de clientes da **Oxford Soluções Digitais**.

O núcleo é uma ferramenta de gestão de tarefas, processos e projetos para o
setor de Operações (substituto de Monday/Trello/ClickUp). Ver o
[PRD](./docs/PRD.md) e o [Planejamento](./docs/PLANEJAMENTO.md).

## Stack

- **Next.js 16** (App Router) + TypeScript
- **PostgreSQL** + **Drizzle ORM**
- **Better Auth** (e-mail/senha, convites)
- **Tailwind CSS**

## Status

**MVP completo** — as 5 fases do PRD entregues e verificadas ponta a ponta.

- **Fase 0 — Fundação** (concluída): autenticação por convite, cargos e
  permissões orientados a dados, cadastro de clientes.
- **Fase 1 — Núcleo de tarefas** (concluída): tarefas 5W2H com subtarefas,
  links do Google Drive, máquina de estados de status, dashboard "Minhas
  Tarefas", eixos por cliente e por área, motor de recorrência e trilha de
  atividade.
- **Fase 2 — Hierarquia e Head** (concluída): visibilidade escopada por cargo
  (filas e clientes), sistema Head (SOS, auditoria por amostragem, indicadores
  de treinamento).
- **Fase 3 — Dashboards gerenciais** (concluída): semáforo de saúde por
  cliente (regra D9) e dashboard agregado de gestão (CEO/COO) com drill-down.
- **Fase 4 — Modo Cliente** (concluída): portal isolado (`/portal`) com login
  por magic link, fila de aprovação de entregáveis, decisão com log imutável
  (trigger no Postgres) e histórico.
- **Fase 5 — Integrações de performance** (concluída): conectores read-only
  Meta/Google Ads (credenciais cifradas por cliente), sync com cache resiliente
  e dashboards de KPIs (interno + portal).

### Dados reais de anúncios (Meta Ads e Google Ads)

Os dashboards usam as **APIs oficiais** (somente leitura). A configuração é
feita uma vez, pela Oxford, e vale para todos os clientes:

1. **Meta** — em *Administração → Integrações*, cole o token de um **Usuário
   do Sistema** do Business Manager da Oxford (permissão `ads_read`, validade
   "Nunca", com acesso às contas de anúncios dos clientes).
2. **Google** — configure na Vercel `GOOGLE_ADS_DEVELOPER_TOKEN`,
   `GOOGLE_ADS_CLIENT_ID` e `GOOGLE_ADS_CLIENT_SECRET` (cliente OAuth "Web",
   redirect `https://<domínio>/api/integracoes/google/callback`). Depois clique
   em **Conectar Google Ads** em *Administração → Integrações* com a conta que
   administra o MCC.
3. Em cada cliente (*Clientes → cliente → Integrações de anúncios*), escolha a
   conta de anúncios na lista. A primeira coleta acontece na hora.

Atualização **manual**: botão "Sincronizar" na página do cliente ou
"Sincronizar todos os clientes agora" em *Administração → Integrações* (ou
`npm run ads:sync`). Os dashboards mostram a última coleta com a hora.
`ADS_MODE=sample` liga dados de exemplo (só para demonstração).

### Vendas da Shopify × campanhas

Somente leitura (escopo `read_orders`). Configuração:

1. No Partner Dashboard da Shopify, no app do OxfordOS, cadastre a **URL de
   redirecionamento** `https://<domínio>/api/integracoes/shopify/callback`, o
   escopo `read_orders` e, nos webhooks de conformidade
   (`customers/data_request`, `customers/redact`, `shop/redact`), a URL
   `https://<domínio>/api/integracoes/shopify/webhooks`. A tela
   *Administração → Integrações → Shopify* mostra esses valores.
2. Na mesma tela, cole o **Client ID** e o **Client Secret** do app (ficam
   cifrados no banco; o `ENCRYPTION_KEY` continua obrigatório).
3. Em *Clientes → cliente → Integrações*, informe o domínio da loja
   (`loja.myshopify.com`) e autorize o app. A 1ª coleta roda na hora; depois
   use "Sincronizar" (a coleta da Shopify também entra no "Sincronizar todos").

Para cruzar vendas com campanhas, os anúncios precisam enviar o
`utm_campaign` com o **ID da campanha** (Meta: `{{campaign.id}}`; Google:
`{campaignid}`) e, de preferência, `utm_source` (`facebook`/`google`). Também
casa pelo nome da campanha. Vendas sem UTM entram só nos totais da loja.
Contam apenas pedidos pagos (sem teste, cancelados, pendentes e reembolsados),
com valor líquido de reembolsos. Sem `read_all_orders`, a Shopify devolve só
~60 dias de pedidos. `SHOPIFY_API_VERSION` troca a versão da Admin API.

Tarefas recorrentes são geradas automaticamente em segundo plano quando a
equipe usa o sistema (no máximo a cada 30 min) — não há agendador externo.

### Atualização de banco ao publicar

As migrações rodam **automaticamente no deploy de produção**: `npm run build`
executa `src/db/migrate-on-build.ts` antes do `next build`, usando o banco
da integração Neon (`DATABASE_URL_UNPOOLED`/`DATABASE_URL`). Se uma migração
falhar, o build falha e a versão anterior continua no ar. Sem banco
configurado (build local), o passo é pulado. `npm run build:app` builda sem
migrar.

**Conexão do app × migrações (multi-tenancy, Fase 2d):** com a variável
`APP_DATABASE_URL` definida, o app conecta com ela (papel restrito
`oxfordos_app`, sujeito ao RLS); as migrações continuam com o papel dono de
`DATABASE_URL_UNPOOLED`/`DATABASE_URL` e recusam o papel do app. Sem
`APP_DATABASE_URL`, o app usa `DATABASE_URL`, como antes. Não coloque
`APP_DATABASE_URL` no `.env` local usado pelos scripts de seed. Runbook em
`docs/escala/fase-2-multi-tenancy.md` (seção 2d).

**Deploys de preview não migram** (`VERCEL_ENV=preview`): sem um banco
próprio por preview, eles apontariam para o banco de produção e aplicariam
migrações de código ainda não aprovado. Quando a integração Neon estiver
criando um banco (branch) por preview, defina `MIGRATE_ON_PREVIEW=true` no
ambiente **Preview** da Vercel para que cada preview migre o seu banco.
Consequência: um preview com migração nova, sem banco próprio, pode falhar
nas telas que usam as colunas novas — esperado.

## Escopo atual: setor de Operações

O desenvolvimento está focado no setor de Operações. Os cargos de outros
setores (CFO, CMO, CSO, Closer, SDR) estão **desativados** (`roles.is_active`):
não concedem acesso e não aparecem nas telas de Admin; as atribuições já feitas
não são apagadas. Para reativar, mude `active` do cargo em `src/lib/rbac.ts` e
rode `npm run db:seed`. CEO e COO seguem ativos (são os administradores).

### Dashboard do cliente (PM)

- **KPIs personalizáveis** (permissão `clientes.definir_kpis`): em
  *Clientes → cliente → Performance*, "Personalizar KPIs e gráficos" define quais
  KPIs aparecem nos cartões (e em que ordem) e quais gráficos aparecem.
  O **portal do cliente espelha esse dashboard** (mesmos KPIs, gráficos e aba
  Geral), então PM e cliente olham sempre os mesmos números; as mudanças
  aparecem para o cliente assim que o PM salva. Mensagens de erro das
  integrações nunca vão para o navegador do cliente. Catálogo em
  `src/lib/ads/kpis.ts`.
- **Aba "Geral"** (com 2+ plataformas na mesma moeda):
  soma Meta + Google nos cartões e na tabela de campanhas (cada campanha com o
  logo da sua plataforma). KPIs derivados (ROAS, CPA, CTR…) são recalculados
  sobre os totais somados.
- **Várias contas por plataforma:** um cliente pode ter mais de uma conta de
  anúncios Meta e/ou Google (cada uma é uma integração; reconectar o mesmo ID só
  atualiza a credencial). Os números das contas da mesma plataforma são somados
  (totais, campanhas e série diária); um período só entra se todas as contas
  têm dado dele e na mesma moeda.
- **Gráficos** (até 12 por cliente): cada um com o seu **KPI**, **tipo** (linha,
  barras ou rosca) e **visão** — *Comparar plataformas* (padrão: uma série
  por plataforma; barras empilhadas quando o KPI se soma) ou uma plataforma. A rosca divide por **campanha** (5 maiores + "Outras") ou por
  **plataforma**, e só aceita KPIs que se somam. Cada cartão tem tooltip,
  teclado e tabela equivalente, e dá para trocar KPI/tipo/visão na hora (o que
  fica salvo é definido pelo PM no painel). O período segue o filtro do
  dashboard. Lógica em `src/lib/ads/chart-data.ts` e `combine.ts`.
- A série diária vem da própria coleta: após atualizar o sistema, clique em
  "Sincronizar" para gerar os gráficos de dados já coletados.
- **Excluir cliente** (permissão `clientes.excluir`, PM só os seus): apaga o
  cliente com tarefas, contatos, entregáveis e integrações, pedindo para digitar
  o nome. Clientes com decisões de aprovação registradas **não podem ser
  excluídos** (o log é imutável) — só desativados.

## Ambientes

- **Modo Interno** (`/`, `/tarefas`, `/clientes`, `/filas`, `/head`,
  `/gestao`, `/admin`): colaboradores, login por e-mail/senha. A tela
  **Tarefas** (`/`) reúne a lista e o cronograma (Gantt) como duas visões do
  mesmo conjunto (`/cronograma` redireciona para `/?visao=cronograma`).
- **Modo Cliente** (`/portal`): clientes, login por magic link. Isolado do
  Modo Interno (sessão e proxy próprios).

## Setup de desenvolvimento

Pré-requisitos: Node 20+, PostgreSQL 16.

```bash
# 1. Dependências
npm install

# 2. Variáveis de ambiente
cp .env.example .env   # ajuste DATABASE_URL e os segredos

# 3. Banco: aplica o schema e semeia cargos + permissões
npm run db:migrate
npm run db:seed

# 4. Cria o primeiro admin (não há convite inicial sem um admin)
npm run db:bootstrap-admin -- "Seu Nome" voce@oxford.com suaSenhaForte

# 5. Sobe a aplicação
npm run dev
```

Acesse http://localhost:3000 e entre com o admin criado no passo 4.

### Scripts úteis

| Script | Descrição |
|---|---|
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Aplica migrações pendentes (só em produção) + build |
| `npm test` | Testes de unidade (sem banco, sem rede) |
| `npm run test:integration` | Testes com Postgres local (ver "Testes e CI") |
| `npm run db:generate` | Gera migração a partir do schema |
| `npm run db:migrate` | Aplica migrações |
| `npm run db:seed` | Semeia cargos e permissões (idempotente) |
| `npm run db:studio` | Drizzle Studio (inspeção do banco) |
| `npm run db:bootstrap-admin` | Cria o primeiro admin |
| `npm run tasks:recurrence` | Gera ocorrências de tarefas recorrentes (o app já faz isso sozinho) |
| `npm run db:demo` | Semeia dados de demonstração (usuários, cliente, tarefas) |
| `npm run ads:sync` | Coleta métricas de todas as integrações (equivale ao botão "Sincronizar todos") |

## Testes e CI

- **Unidade** (`tests/unit/`): `npm test`. Sem banco e sem rede.
- **Integração** (`tests/integration/`): `npm run test:integration` com
  `TEST_DATABASE_URL` apontando para um Postgres **local** cujo banco termine
  em `_test` (ex.: `postgres://postgres:senha@localhost:5432/oxfordos_test`).
  O teste apaga e recria o schema; por isso recusa qualquer outro endereço
  (nunca roda contra o Neon). Com `TEST_AS_APP_ROLE=true`, o app conecta como
  o papel `oxfordos_app` (sem `BYPASSRLS`) e a suíte roda sob o RLS.
  Não rode duas suítes ao mesmo tempo no mesmo banco: cada uma zera o schema.
  Em bancos diferentes do mesmo Postgres, pode.
- Scripts de banco (`db:seed`, `db:bootstrap-admin`, `db:demo`) gravam a
  organização Oxford explícita. Desde a 2e, insert em tabela da organização sem
  `withTenant` (ou org informada) falha: não cai mais na Oxford.
- `TENANT_STRICT=true` faz falhar qualquer operação sem organização no contexto
  (os testes já usam). Em produção, ligue quando o aviso "operação sem
  organização no contexto" não aparecer mais nos logs.
- Usa o executor nativo do Node (`node --test`) com `tsx`, sem dependência
  extra de teste.
- Testes nunca chamam APIs reais (Meta, Google, Shopify, IA).
- **CI** (`.github/workflows/ci.yml`) roda em todo PR: lint, tipos, testes de
  unidade, testes de integração num Postgres efêmero (como dono e como papel
  do app, sob RLS), checagem de que
  `schema.ts` está em dia com as migrações, e `build:app`. Não usa segredos.

## Monitoramento de erros (Sentry) e logs

- Desligado até existir DSN. Para ligar, cadastre na Vercel (Production e
  Preview): `SENTRY_DSN` (servidor) e `NEXT_PUBLIC_SENTRY_DSN` (navegador) com
  o DSN do projeto no Sentry. Redeploy depois.
- Só erros (sem rastreamento de desempenho nem replay). Antes de enviar,
  remove cookies, cabeçalhos de autorização, corpo e query da requisição,
  tokens em textos e e-mails; usuário só por id
  (`src/lib/observability/`).
- Logs do servidor: use `log` de `src/lib/log.ts` (JSON por linha, campos
  sensíveis removidos; `log.error` com `err` também vai ao Sentry). Nunca
  logue e-mail, token ou credencial.
- Source maps ainda não são enviados (exige `SENTRY_AUTH_TOKEN`); as pilhas
  aparecem no código minificado.

## Chamados do portal e avisos

O cliente abre **chamados** em `/portal/chamados` (assunto, tipo e descrição) e
acompanha a conversa. Cada chamado cai para o **PM do cliente** (sem PM, para os
administradores) em `/chamados`, com **prazo de 24 horas úteis** para responder.

- **Horas úteis:** segunda a sexta, 9h–18h (Brasília); fora disso o relógio
  para. Feriados não são considerados (ajuste em `src/lib/business-hours.ts`).
- **Avisos ao PM** (sino em *Notificações*, contador no menu e aviso na tela):
  chamado novo, nova mensagem do cliente e prazo — faltando **12h**, **3h** e
  **15min** úteis e quando o **prazo encerra**.
- Se o cliente responde depois de uma resposta, o chamado reabre com novo prazo
  de 24h úteis. Só o PM do cliente (ou administrador/COO) responde e encerra.
- **Quando os avisos saem:** a cada minuto enquanto alguém estiver com o
  OxfordOS aberto. Para sair também com o sistema fechado, configure na Vercel
  `CRON_SECRET` (um texto aleatório longo) e, no GitHub (*Settings → Secrets*),
  `APP_URL` e `CRON_SECRET` — o workflow `avisos-chamados.yml` chama
  `/api/cron/sla` a cada 5 minutos (o GitHub pode atrasar alguns minutos).

## Eventos de conversão e métricas personalizadas

- **Todos os eventos:** a coleta guarda cada evento de conversão com quantidade
  e valor. Na Meta, todos os `action_type` (cliques no link, visitas à página de
  destino, carrinho, checkout, compra…). No Google, cada ação de conversão da
  conta (primárias e secundárias, via `all_conversions`).
- **Eventos padronizados** (`std.*`: compras, carrinho, checkout, visitas à página
  de destino, leads…) somam Meta + Google na aba Geral. No Google, se a
  categoria tem ação primária, contam só as primárias (evita somar a mesma
  compra da tag do Google e do GA4); sem primária, contam todas.
- **Escolher no dashboard:** "Personalizar KPIs e gráficos" → aba "Eventos de
  conversão" → quantidade, valor ou custo por evento. O portal espelha.
- **Métricas personalizadas:** fórmulas com `+ - * /`, números e variáveis entre
  chaves — ex: Connect Rate = `{ev:std.landing_page_view} / {clicks}` (vem
  pronta). Criadas por quem define KPIs (ou admin) e valem para todos os
  clientes; cada cliente escolhe se exibe.
- Snapshots antigos não têm eventos (aparecem como "—") até a próxima
  sincronização.

## Onboarding de clientes

- **Modelo (Administração → Onboarding):** o admin mantém a lista de etapas —
  fase, responsável por cargo (CS, PM ou Gestor de Tráfego), área, prazo em
  D0 + N dias úteis, dependências ("só começa depois de"), visibilidade no
  portal e instruções para o cliente. Vem com um modelo padrão de 25 etapas.
- **Iniciar:** na página do cliente → "Onboarding" → escolher o D0. Cada etapa
  vira uma tarefa (aparece em Tarefas e no Cronograma), com o responsável tirado
  da Equipe do cliente (PM do cliente, Gestor de Tráfego e CS elencados). O
  modelo é copiado: mudá-lo depois não altera onboardings em andamento. Podem
  iniciar: admin, Head/CEO/COO, PM e CS com acesso ao cliente. Só o admin exclui
  um onboarding (apaga as tarefas geradas).
- **Dependências:** uma etapa não sai de "A fazer" enquanto as anteriores não
  forem concluídas (admin pode furar a fila). Ao concluir uma etapa, quem foi
  liberado é avisado no sino; ao concluir todas, o PM é avisado.
- **Aguardando cliente:** status novo de tarefa. Não conta como atraso e, ao
  sair dele, o prazo anda o mesmo tempo que ficou parado.
- **Painel (menu Onboarding):** % concluído, fase atual, atrasos e etapas
  travadas no cliente, por cliente.
- **Portal:** aba "Onboarding" (só leitura) com o progresso, as etapas
  visíveis e "O que precisamos de você" (pendências do cliente já liberadas).

## Chat interno

Cada cliente tem um chat em grupo para a equipe (`/chat`, ou o botão *Chat da
equipe* na página do cliente). Participa quem tem acesso ao cliente — mesma
regra do resto do sistema: PM e Gestor de Tráfego só dos clientes em que estão
elencados; Head, CEO e COO de todos. Mensagens aparecem em até ~4 segundos
(sem conexão em tempo real: a hospedagem é serverless), com contador de não
lidas por cliente e no menu. Cada pessoa apaga as suas mensagens; administradores
apagam qualquer uma (some para todos, fica o marcador "Mensagem apagada").
Cliente inativo: chat somente leitura. O cliente do portal **não** vê este chat.

## Agentes de IA

Agentes pessoais do PM (permissão `agentes.gerenciar`), em `/agentes`. Especificação
no PRD §12; plano em `docs/PLANO-AGENTES.md`.

- **Ligar:** defina `AGENTS_ENABLED=true` na Vercel. Sem isso o módulo fica desligado
  (menu oculto, telas e ações recusam) e o resto do sistema não muda.
- **Ações nas plataformas (Meta/Google):** interruptor separado `AGENTS_ACTIONS_ENABLED=true`
  (padrão desligado). Catálogo v1: pausar, ativar e alterar orçamento diário. Cada agente
  nasce em **modo simulação** (registra no log, não envia nada), com limites por execução,
  por dia e variação máxima de orçamento. Log imutável (gatilhos no banco) na aba **Ações**,
  com **Desfazer** só para o dono. Ações só rodam no chat privado ou em agendamentos com
  "permitir ações". Escrita real nas plataformas ainda **não foi testada contra contas reais**:
  valide em simulação e depois numa conta de teste.
- **Chaves de IA:** cada usuário cadastra a própria chave (Anthropic ou OpenAI) em
  *Agentes → Chaves de IA*. A chave é testada antes de salvar, guardada cifrada
  (`ENCRYPTION_KEY`) e exibida só com os 4 últimos caracteres. O custo vai para a
  conta dona da chave.
- **Agente:** nome, instruções, personalidade, chave, **modelo escolhido em lista**
  (carregada da API do provedor com a sua chave; se a API falhar, aparece uma lista
  de modelos comuns com aviso) e limite opcional de execuções por dia. Abas
  **Testar** (conversa sem ferramentas), **Agendamentos** e **Log** (cada execução
  com entrada, saída, tokens, duração e erro).
- **Agendamentos** (estilo tarefas agendadas do Claude): a cada disparo o agente
  recebe a instrução salva e o resultado vai para o log, para uma notificação e,
  opcionalmente, para o chat interno de um cliente (só a equipe Oxford vê).
  Frequências: a cada hora, todo dia, dias úteis, toda semana, todo mês, uma vez ou
  cron avançado (5 campos), com fuso horário, pausar/ativar e **Executar agora**.
  Intervalo mínimo de 1 hora. Execuções perdidas (sistema fora do ar) não são
  recuperadas: o próximo horário é calculado a partir de agora.
- **Como o horário dispara:** o workflow `agentes-agendados.yml` chama
  `/api/cron/agentes` a cada 5 minutos, com os mesmos secrets dos avisos de chamados
  (`APP_URL` e `CRON_SECRET`). O GitHub pode atrasar alguns minutos. Sem esses
  secrets, os agendamentos não disparam sozinhos (o **Executar agora** continua
  funcionando).
- **Identidade visual:** cada agente tem uma **cor** (paleta curada, contraste ≥ 4,5:1) e
  um **avatar SVG gerado** a partir de uma semente salva no agente (não muda sozinho;
  "Sortear aparência" gera outro). Mensagens de agente no chat do cliente aparecem com
  **selo "Agente"**, avatar e borda na cor dele; o selo só vale para mensagens gravadas
  pelo executor (`agent_id`), nunca para texto digitado por uma pessoa.
- **Markdown seguro:** as respostas dos agentes (teste, log, chat do cliente) são
  renderizadas com formatação (listas, tabelas, código). Imagens, HTML cru e links
  `javascript:` são bloqueados; links abrem em nova aba sem referenciador.
- **Chat privado do PM** (`/agentes/chat`, aba *Conversar*): conversa 1 a 1 com cada um
  dos seus agentes, com seletor de agente e histórico por agente. Só você vê. A aba
  *Testar* continua sendo um sandbox sem ferramentas.
- **@agente no chat da equipe:** no chat de um cliente, o dropdown *Chamar agente* lista
  os agentes ativos dos donos que têm acesso àquele cliente (os seus em *Meus agentes*,
  os de colegas em *Agentes de Fulano*). A mensagem aparece na hora, o agente responde em
  segundo plano (indicador *digitando…*) e a resposta entra no chat com o selo do agente.
  Quem não é o dono só recebe análise e resposta. O uso conta na chave de IA do dono, mas
  com **cota própria**: *Chamadas da equipe/dia* (padrão 30 por agente, configurável), que
  não consome o limite do dono, e no máximo 20 chamadas por pessoa por hora. Os limites são
  conferidos de forma atômica (chamadas simultâneas não os ultrapassam) e, se um estoura,
  nenhuma mensagem fica no chat. O dono pode desligar *Disponível nos chats da equipe* em
  cada agente (as instruções do agente podem ser reveladas a quem o chamar). O log mostra
  quem chamou. O histórico do chat vai ao modelo como conteúdo não confiável.
- **Modelos de agente prontos** (analista de campanhas, redator de relatórios, revisor
  de copy), prévia das próximas execuções ao agendar, copiar resposta no teste e filtro
  por status no log.
- Ainda **não** há ferramentas dos agentes (acesso a dados de campanhas) nem ações
  nas plataformas de anúncio (próxima etapa). Nenhuma integração atual (Meta,
  Google, Shopify) foi alterada.

## Link de acesso ao portal (permanente)

O link de acesso de cada contato (*Cliente → Contatos do portal → Copiar link de
acesso*) **não expira** e pode ser aberto quantas vezes for preciso. Quem tem o
link entra no portal daquele cliente: compartilhe só com o contato. Se vazar, use
**Revogar acesso** — o link antigo para de funcionar e o próximo gerado é outro.
Desativar ou excluir o contato também bloqueia o link.

## Acesso por cliente

- **PM** e **Gestor de Tráfego** só enxergam os clientes em que estão
  elencados: o PM responsável do cliente, ou os Gestores listados em
  *Clientes → cliente → Equipe do cliente* (tabela `client_members`). Isso vale
  para tarefas, cronograma, filas, performance e integrações.
- **Head**, **CEO** e **COO** (e Admin) veem todos os clientes.
- Os demais cargos mantêm o escopo anterior (fila da área / tarefas próprias).

## Deploy na Vercel (plano Hobby)

No plano Hobby com repositório privado, a Vercel só publica commits cujo
autor seja o dono da conta Vercel; senão o deploy fica `BLOCKED` ("commit
author did not have contributing access"). Merges feitos pelo botão do GitHub
usam o seu usuário como autor e podem ser barrados. Para destravar: conecte a
conta GitHub certa em *Vercel → Account Settings → Authentication*, ou faça o
upgrade para o Pro.

## Convites e acesso — sem e-mail

O OxfordOS não envia e-mail. Convites de colaborador e links de acesso ao
portal do cliente são **gerados na UI e copiados manualmente** por quem tem
permissão, para entregar pelo canal que preferir (WhatsApp etc.):

- **Colaboradores**: Admin convida em `/admin/usuarios`; o link do convite
  aparece em "Convites pendentes" com um botão "Copiar link".
- **Contatos do cliente**: na página do projeto (`/clientes/[id]`), o painel
  "Contatos do portal" tem "Copiar link de acesso" — gera um magic link
  (válido por 30 min) e copia para a área de transferência.

Não há auto-cadastro nem login self-service por e-mail em nenhum dos dois
ambientes.

## Estrutura

```
src/
├── app/
│   ├── (auth)/           # login e aceite de convite (público)
│   └── (interno)/        # Modo Interno (protegido)
│       ├── admin/        # gestão de usuários, cargos e permissões
│       └── clientes/     # cadastro de clientes
├── db/                   # schema, migrações, seed, bootstrap
├── lib/                  # auth, sessão/permissões, rbac, queries
└── components/           # primitivos de UI
```
