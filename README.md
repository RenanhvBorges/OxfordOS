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

As migrações rodam **automaticamente em todo deploy**: `npm run build`
executa `src/db/migrate-on-build.ts` antes do `next build`, usando o banco
da integração Neon (`DATABASE_URL_UNPOOLED`/`DATABASE_URL`). Se uma migração
falhar, o build falha e a versão anterior continua no ar. Sem banco
configurado (build local), o passo é pulado. `npm run build:app` builda sem
migrar.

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
| `npm run build` | Aplica migrações pendentes + build de produção |
| `npm run db:generate` | Gera migração a partir do schema |
| `npm run db:migrate` | Aplica migrações |
| `npm run db:seed` | Semeia cargos e permissões (idempotente) |
| `npm run db:studio` | Drizzle Studio (inspeção do banco) |
| `npm run db:bootstrap-admin` | Cria o primeiro admin |
| `npm run tasks:recurrence` | Gera ocorrências de tarefas recorrentes (o app já faz isso sozinho) |
| `npm run db:demo` | Semeia dados de demonstração (usuários, cliente, tarefas) |
| `npm run ads:sync` | Coleta métricas de todas as integrações (equivale ao botão "Sincronizar todos") |

## Acesso por cliente

- **PM** e **Gestor de Tráfego** só enxergam os clientes em que estão
  elencados: o PM responsável do cliente, ou os Gestores listados em
  *Clientes → cliente → Equipe do cliente* (tabela `client_members`). Isso vale
  para tarefas, cronograma, filas, performance e integrações.
- **Head**, **CEO** e **COO** (e Admin) veem todos os clientes.
- Os demais cargos mantêm o escopo anterior (fila da área / tarefas próprias).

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
