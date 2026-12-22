# Fase 1 — Rede de segurança

> Plano geral: `docs/escala/01-plano.md` (PR da Fase 0). Esta página registra o que a Fase 1 entregou e o que fica para o dono fazer.

## Entregas

| Item | Onde | Por quê |
|---|---|---|
| Migração só no deploy de produção | `src/db/migrate-policy.ts` (usado por `migrate-on-build.ts`) | Preview apontava para o banco de produção e migrava código não aprovado (risco R1 do diagnóstico) |
| Testes de unidade (48) | `tests/unit/` | Regras de permissão/escopo, cifra, horas úteis, datas, tarefas, cron, higiene de logs |
| Testes de integração (10) | `tests/integration/` | Migrações aplicam do zero; tabelas do `schema.ts` = banco; logs imutáveis; escopo PM/gestor/operador com banco real |
| CI de PR | `.github/workflows/ci.yml` | Lint, tipos, testes, schema × migrações, build, sem segredos |
| Sentry (só erros, desligado sem DSN) | `src/instrumentation*.ts`, `src/app/global-error.tsx`, `src/lib/observability/` | Ver erros de produção sem expor dados pessoais (ADR-0007) |
| Logger estruturado | `src/lib/log.ts` | JSON por linha, campos sensíveis removidos; substitui `console.error` com erros crus |
| Fontes no repositório | `src/app/fonts/`, `src/app/layout.tsx` | O build baixava as fontes do Google; se o download falhasse, a migração já teria rodado e o código novo não entraria |
| Módulo `next/navigation` nos testes | `tests/helpers/next-servidor.mjs` | `lib/session.ts` passou a importá-lo; fora do Next ele não carrega. Os testes usam a versão de servidor, como o Next faz |
| 9 avisos de lint removidos | vários | Lint limpo para o CI ser exigente |

## Decisões

- **`node --test` + `tsx` em vez de Vitest.** O Vitest 4/5 entra em conflito com a dependência opcional do Better Auth e o npm 10 (usado no deploy) falha ou gera lockfile incompatível. O executor nativo do Node não adiciona dependência e o `tsx` já existia.
- **Testes de integração só contra Postgres local com banco `*_test`**: o helper recusa qualquer outro endereço porque apaga o schema.
- **Sentry sem tracing, sem replay e sem logs de console**: custo e, com tracing, o SDK registra prompts e respostas de IA (dados de clientes). Reavaliar na Fase 7.
- **Sem `withSentryConfig` por enquanto**: só serve para enviar source maps e exige `SENTRY_AUTH_TOKEN`. Adicionar quando o dono criar o token.
- `src/lib/agents/actions/executor.ts` mantém seu `console.error` (já registra só o nome do erro; módulo de agentes isolado — CLAUDE.md regra 5).

## O que o dono precisa fazer

1. **Sentry**: criar conta em sentry.io → escolher região de dados (**UE recomendada; não dá para trocar depois**) → criar projeto "Next.js" → copiar o DSN. Na Vercel → Project → Settings → Environment Variables, criar `SENTRY_DSN` e `NEXT_PUBLIC_SENTRY_DSN` (mesmo valor) em Production e Preview → redeploy.
2. **Neon ↔ Vercel**: na integração, ativar a criação de branch de banco por deploy de preview. Depois, na Vercel, criar `MIGRATE_ON_PREVIEW=true` **apenas** no ambiente Preview. Sem isso, previews não migram (comportamento novo e seguro). **Só depois de publicar a Fase 2** e com a cópia por preview funcionando: com `MIGRATE_ON_PREVIEW` ligado e o preview apontando para o banco de produção, ele migraria a produção.
3. **GitHub**: depois do merge, em Settings → Branches, exigir o check **CI / verificar** antes de mesclar no `main` (opcional, recomendado).
