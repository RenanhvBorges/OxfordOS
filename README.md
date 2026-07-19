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

Próxima: Fase 5 — integrações Meta/Google Ads (APIs já aprovadas) para dar vida
aos dashboards de performance (interno e portal do cliente).

## Ambientes

- **Modo Interno** (`/`, `/tarefas`, `/clientes`, `/filas`, `/head`, `/gestao`,
  `/admin`): colaboradores, login por e-mail/senha.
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
| `npm run build` | Build de produção |
| `npm run db:generate` | Gera migração a partir do schema |
| `npm run db:migrate` | Aplica migrações |
| `npm run db:seed` | Semeia cargos e permissões (idempotente) |
| `npm run db:studio` | Drizzle Studio (inspeção do banco) |
| `npm run db:bootstrap-admin` | Cria o primeiro admin |
| `npm run tasks:recurrence` | Gera ocorrências de tarefas recorrentes (rodar via cron) |
| `npm run db:demo` | Semeia dados de demonstração (usuários, cliente, tarefas) |

## Fluxo de convite (colaboradores)

Não há auto-cadastro. O Admin convida (`/admin/usuarios`), o colaborador recebe
um link, define a senha e ativa o acesso. Em desenvolvimento (sem provedor de
e-mail), o link do convite é exibido no console e pode ser copiado direto pela
tela de convites pendentes.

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
