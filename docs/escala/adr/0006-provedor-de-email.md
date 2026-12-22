# ADR-0006 — Provedor de e-mail: Resend + React Email (pt-BR)

- **Status**: proposto · **Decisão base**: D6
- **Contexto**: hoje a plataforma **não envia e-mail** (D20; CLAUDE.md regra 6). Autoatendimento (Fase 6) precisa de: verificação de e-mail no cadastro, redefinição de senha, convite e aviso de fim de trial.

## Decisão

1. **Resend** como provedor, templates em **React Email**, todos em pt-BR.
2. **Região de envio `sa-east-1` (São Paulo)** no domínio do Resend (D5, dados no Brasil).
3. Remetente em subdomínio dedicado (ex.: `mail.<domínio-da-plataforma>`), com SPF, DKIM e DMARC — **valores dos registros DNS vêm do painel do Resend; não inventar**.
4. **Envio pela fila** (Inngest), com idempotência por `tipo + destinatário + objeto`.
5. **Fluxo atual preservado**: convites e magic links continuam podendo ser copiados na UI. E-mail é adicional, ligado por flag por org. A regra 6 do CLAUDE.md passa a ser "convite/magic link sempre copiável; e-mail opcional" (atualizar na Fase 6).
6. Logs de envio guardam só id do usuário/destinatário interno, nunca o endereço (sem PII em log).

## Custos (página de preços; pode mudar)

Free: 3.000 e-mails/mês e 100/dia (suficiente para piloto). Pro: US$ 20/mês, 50 mil e-mails.

## Alternativas

Amazon SES (mais barato em volume, mais configuração), Postmark (bom para transacional, sem região Brasil **[a confirmar]**). Mantém D6.

## Fontes

- Preços: https://resend.com/pricing
- Regiões de envio (inclui `sa-east-1`): https://resend.com/docs/dashboard/domains/regions
- React Email: https://react.email/docs **[endereço não aberto nesta fase; conferir]**
