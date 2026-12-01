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
- Não há suíte de testes ainda.

## Estrutura

- `src/app/(interno)/` — Modo Interno (colaboradores, login e-mail/senha)
- `src/app/(cliente)/portal/` — Modo Cliente (magic link). Isolado do interno.
- `src/app/(auth)/` — login e convites
- `src/proxy.ts` — gate de 1º nível (Next 16 usa `proxy.ts`, não `middleware.ts`)
- `src/lib/` — regra de negócio: `session.ts` (usuário/permissões), `scope.ts` (visibilidade por cargo/cliente), `rbac.ts` (catálogo de permissões), `*-service.ts`, `ads/` (Meta/Google, read-only)
- `src/db/` — `schema.ts`, `migrations/`, seeds e scripts

## Regras do projeto

1. **Antes de escrever código Next.js**, leia o guia relevante em `node_modules/next/dist/docs/` (ver AGENTS.md). Se `node_modules` não existir, rode `npm install`.
2. **Permissões e escopo**: toda Server Action e página deve validar com `requireUser`/`requirePermission` (`lib/session.ts`) e checar escopo com `lib/scope.ts` (`canViewTask`, `canAccessClient`...). Nunca confiar só no proxy.
3. **Isolamento Interno × Cliente**: sessões, cookies e rotas separados. Nada do portal pode expor dados internos (ver PRD §2 e §9).
4. **Banco**: alterar apenas `schema.ts` + `db:generate`. Nunca editar migração já gerada/aplicada. Migrações rodam automaticamente no deploy, então revise o SQL antes de commitar.
5. **Dados de anúncios são somente leitura** (Meta/Google). Credenciais são cifradas (`lib/crypto.ts`); nunca logar nem expor.
6. **Sem e-mail**: convites e magic links são gerados na UI e copiados manualmente.
7. Textos de UI, commits e docs em **português (pt-BR)**. Simplicidade acima de configurabilidade (PRD §2).
8. `.env*` nunca é commitado (exceto `.env.example`). Não ler nem imprimir segredos.

## Como trabalhar comigo (dono do projeto)

- O dono está aprendendo engenharia de software: explique o *porquê* das decisões, de forma concisa e objetiva.
- **Não altere código sem pedido explícito.** Proponha, aguarde o OK, depois implemente.
- Não trate dúvida como certeza: diga o que foi verificado e o que é hipótese.
- Não criar PR sem pedido.

## Agentes e skills (`.claude/`)

- Agentes: `revisor-seguranca-rbac`, `revisor-migracoes`, `revisor-codigo`
- Skills: `/verificar` (lint + tipos + build), `/nova-migracao` (fluxo seguro de migração)
- Configuração compartilhada: `.claude/settings.json`; preferências pessoais ficam em `.claude/settings.local.json` (ignorado pelo git).
