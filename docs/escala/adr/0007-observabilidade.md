# ADR-0007 — Observabilidade: Sentry + logs estruturados

- **Status**: proposto · **Decisão base**: D6
- **Contexto**: hoje não há rastreio de erros nem logs estruturados; jobs rodam sem visibilidade.

## Decisão

1. **Sentry** (`@sentry/nextjs`) com `instrumentation.ts` e `onRequestError = Sentry.captureRequestError` (Next 16 suportado).
2. **Sem PII nem segredos**: `sendDefaultPii: false`; `beforeSend` remove cabeçalhos `authorization`/`cookie`, corpo de requisição e campos com nome de token/segredo; usuário identificado só por **id** (nunca e-mail). Tags: `organization_id`, `job`.
3. **Região de armazenamento**: Sentry oferece EUA ou UE, escolha **irreversível** por organização Sentry → escolher **UE (Frankfurt)** por ser o regime mais próximo da LGPD **[recomendação; decisão do dono]**. Não há região Brasil.
4. **Logger estruturado** (JSON em stdout, lido pelos logs da Vercel): campos fixos `ts, level, msg, orgId, userId (id), requestId, job`. Proibido logar objetos de credencial, tokens, corpo de webhook.
5. **Upstash Redis** (D6) fica para **rate limit** (`@upstash/ratelimit`) no cadastro/login/portal na Fase 6; não é observabilidade. Região primária São Paulo **[a confirmar no painel; doc mostra sa-east-1 como região de leitura]**.
6. Alertas mínimos (Fase 7): taxa de erro, falha de job da fila, falha de sync por org.

## Custos

Sentry: plano gratuito para começar **[limites a confirmar no painel no momento da criação]**. Upstash Free: 500 mil comandos/mês.

## Fontes

- Sentry Next.js (manual setup, `captureRequestError`): https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/
- Sentry — local de armazenamento (EUA/UE, irreversível): https://docs.sentry.io/organization/data-storage-location/
- Next.js 16 `instrumentation` (doc local): `node_modules/next/dist/docs/01-app/02-guides/instrumentation.md`
- Upstash — Global Database/regiões: https://upstash.com/docs/redis/features/globaldatabase · preços: https://upstash.com/docs/redis/overall/pricing **[caminho a conferir]**
