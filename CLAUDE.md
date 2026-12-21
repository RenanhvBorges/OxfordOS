@AGENTS.md

# OxfordOS

Sistema de gestão interna (tarefas/projetos de Operações) e portal de clientes da Oxford Soluções Digitais.
Produto, regras e escopo: `docs/PRD.md` e `docs/PLANEJAMENTO.md`. Setup e scripts: `README.md`.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript strict · PostgreSQL + Drizzle ORM · Better Auth · Tailwind 4. Deploy na Vercel + Neon.

## Comandos

- `npm run dev` — servidor local
- `npm run lint` — ESLint
- `npx tsc --noEmit` — checagem de tipos (não há script; rodar direto)
- `npm run db:generate` — gera migração a partir de `src/db/schema.ts`
- `npm run db:migrate` — aplica migrações (o `npm run build` já faz isso no deploy)
- `npm run build:app` — build sem migrar (usar em verificação local)
- `npm test` — testes de unidade (`tests/unit/`, `node --test` + `tsx`)
- `npm run test:integration` — testes com Postgres local (`TEST_DATABASE_URL`, banco `*_test`; nunca Neon)
- CI de PR: `.github/workflows/ci.yml` (lint, tipos, testes, schema × migrações, build)

## Estrutura

- `src/app/(interno)/` — Modo Interno (colaboradores, login e-mail/senha)
- `src/app/(cliente)/portal/` — Modo Cliente (magic link). Isolado do interno.
- `src/app/(auth)/` — login e convites
- `src/proxy.ts` — gate de 1º nível (Next 16 usa `proxy.ts`, não `middleware.ts`)
- `src/lib/` — regra de negócio: `session.ts` (usuário/permissões), `scope.ts` (visibilidade por cargo/cliente), `rbac.ts` (catálogo de permissões), `*-service.ts` (tarefas, chamados, chat, notificações, onboarding, métricas, vendas), `ads/` (Meta/Google), `shopify/` (vendas)
- `src/app/api/cron/` — rotas chamadas por agendador externo (GitHub Actions em `.github/workflows/`) com `Authorization: Bearer $CRON_SECRET`. Tarefas leves também rodam via `after()` no layout interno.
- `src/db/` — `schema.ts`, `migrations/`, seeds e scripts

## Regras do projeto

1. **Antes de escrever código Next.js**, leia o guia relevante em `node_modules/next/dist/docs/` (ver AGENTS.md). Se `node_modules` não existir, rode `npm install`.
2. **Permissões e escopo**: toda Server Action e página deve validar com `requireUser`/`requirePermission` (`lib/session.ts`) e checar escopo com `lib/scope.ts` (`canViewTask`, `canAccessClient`...). Nunca confiar só no proxy.
3. **Isolamento Interno × Cliente**: sessões, cookies e rotas separados. Nada do portal pode expor dados internos (ver PRD §2 e §9).
4. **Banco**: alterar apenas `schema.ts` + `db:generate`. Nunca editar migração já gerada/aplicada. Migrações rodam automaticamente no deploy, então revise o SQL antes de commitar.
5. **Plataformas externas**: as telas são somente leitura (Meta, Google, Shopify). A única escrita permitida nas plataformas de anúncio é a dos **agentes de IA** (PRD §12), restrita às ações permitidas e aos limites de cada agente, sempre com registro em log imutável (valor anterior e novo). **Agentes não podem afetar as funções atuais**: código em módulo próprio, sem alterar a leitura/sincronização existentes em `lib/ads/` e `lib/shopify/`, falhas isoladas e chamadas contidas para não esgotar a cota das APIs (PRD §12.4). Credenciais e chaves de API são cifradas (`lib/crypto.ts`); nunca logar nem expor ao navegador.
6. **Sem e-mail**: convites e magic links são gerados na UI e copiados manualmente.
7. Textos de UI, commits e docs em **português (pt-BR)**. Simplicidade acima de configurabilidade (PRD §2).
8. `.env*` nunca é commitado (exceto `.env.example`). Não ler nem imprimir segredos.
9. **Logs**: no servidor use `log` de `lib/log.ts` (nunca `console.*` com objetos de erro crus). Sem e-mail, token ou credencial em log; pessoa só por id.
10. Migrações só rodam no deploy de **produção**; preview não migra (salvo `MIGRATE_ON_PREVIEW=true` com banco próprio do preview).
11. **Multi-tenant**: toda tabela nova é da organização e usa `organizationId: organizationIdColumn()` + `tenantPolicy()` (RLS) em `schema.ts`, salvo se for global (lista `GLOBAL_TABLES`). Plano e ADRs em `docs/escala/`. Acesso ao banco: `withTenant(orgId, tx => …)` (`lib/db/tenant.ts`, org em `user.organizationId`) ou `systemDb` (`lib/db/system.ts`, só tabelas globais: auth e filiação; token que chega sem org usa as buscas `orgOf…`/`shopifyShopOwners` e relê em `withTenant`); importar `db` cru é barrado pelo lint (a lista de legado `eslint.db-legado.mjs` está vazia e não volta a crescer). Com `APP_DATABASE_URL` definida (2d), o app conecta como `oxfordos_app` (RLS ativo; migrações seguem no dono): consulta sem organização volta vazia ou falha. Desde a 2e, o default de `organization_id` é a org da transação: insert fora de `withTenant` falha (não cai mais na Oxford); scripts informam a org explícita. Desde a 2f, admin/ativo são **por organização** e vêm de `organization_members` (`user.isAdmin` da sessão ou `lib/org-members.ts`); `users.isAdmin/isActive` é cópia legada para rollback, barrada pelo lint. Mudança de equipe (ativar, cargos, excluir) passa por `lib/users.ts`, que trava a org (`lockTeam`). Índice único novo inclui `organization_id`. Rotinas sem requisição (crons, agentes) rodam em `runAsOrg(orgId, …)` e percorrem `listOperatingOrgIds()`. No portal do cliente, a org vem de `getCurrentClient().organizationId` → `withTenant(...)`; nunca `tenantDb` (pegaria o colaborador logado no mesmo navegador).

## Como trabalhar comigo (dono do projeto)

- O dono está aprendendo engenharia de software: explique o *porquê* das decisões, de forma concisa e objetiva.
- **Não altere código sem pedido explícito.** Proponha, aguarde o OK, depois implemente.
- Não trate dúvida como certeza: diga o que foi verificado e o que é hipótese.
- Não criar PR sem pedido.
- Branches de trabalho partem do `main` atualizado (`git fetch origin main`). Os PRs entram por squash, então não reaproveitar branch antiga já mesclada.

## Agentes e skills (`.claude/`)

- Agentes: `revisor-seguranca-rbac`, `revisor-migracoes`, `revisor-codigo`
- Skills: `/verificar` (lint + tipos + build), `/nova-migracao` (fluxo seguro de migração)
- Configuração compartilhada: `.claude/settings.json`; preferências pessoais ficam em `.claude/settings.local.json` (ignorado pelo git).
