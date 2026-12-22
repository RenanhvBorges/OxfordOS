# ADR-0002 — Fila de jobs: Inngest

- **Status**: proposto · **Decisão base**: D2 (Inngest como padrão; comparar só se houver bloqueio real)
- **Contexto**: [00-diagnostico §6, R14](../00-diagnostico.md)

## Decisão

Adotar **Inngest** para: lembretes de SLA, recorrências, agendamentos de agentes, tarefas de agentes, respostas de agente no chat e sync de anúncios.

- **Dispatcher por cron** (`TZ=America/Sao_Paulo`): lista orgs ativas (acesso de sistema) e emite um evento por org.
- **Concorrência por org**: `concurrency: [{ key: "event.data.organizationId", limit: N }, { limit: M }]` (até 2 restrições por função) → uma org não monopoliza a fila.
- **Throttle por org/conta** nas chamadas a Meta/Google/Shopify para respeitar cota.
- **Idempotência** por chave (ex.: `orgId + scheduleId + horário`), lembrando que ela vale 24 h e **não** desfaz efeitos externos → escrita nas plataformas continua protegida pelo log imutável e pelas checagens dos agentes.
- **Payloads só com ids** (sem PII nem segredos): o estado dos steps fica armazenado na Inngest.
- Cada `step` precisa caber no timeout da função na Vercel; definir `maxDuration` em `/api/inngest`.
- **Transição**: rotas `/api/cron/*` e GitHub Actions continuam ativos até a fila provar paridade; flag por job.

## Alternativas

| Opção | Prós | Contras |
|---|---|---|
| **Inngest** (escolhida) | concorrência/throttle por chave nativos; cron com fuso; retries; painel | dados de steps fora do Brasil **[região a confirmar]**; plano Pro a partir de US$ 99/mês se passar do free |
| Vercel Workflows | mesma plataforma; GA em abr/2026; US$ 0,02/1k eventos | Queues ainda beta; concorrência por chave **[a confirmar]** |
| Trigger.dev | barato (Hobby US$ 10, Pro US$ 50) | regiões não documentadas no que encontrei; outro runtime para operar |
| Manter GitHub Actions + rotas | zero custo | sem isolamento por org, retry ou observabilidade |

Não há bloqueio real encontrado para Inngest → mantém D2. Gatilho para reavaliar: residência de dados exigida por cliente ou custo acima do plano.

## Custos (verificado nas páginas de preço; podem mudar)

- Inngest Free: 50 mil execuções/mês, 5 steps concorrentes, sem excedente. Pro: a partir de US$ 99/mês, 1 milhão de execuções, 100 concorrentes. Cada run e cada step contam como execução.
- Estimativa de uso **[hipótese]**: dispatchers a cada 5 min (≈ 8.640 runs/mês cada) + 1 run por org por ciclo → o free estoura com poucas orgs; planejar Pro na Fase 4.

## Fontes

- Preços: https://www.inngest.com/pricing
- Concorrência por chave: https://www.inngest.com/docs/guides/concurrency · multi-tenancy (flow control): https://www.inngest.com/docs/guides/flow-control
- Throttle: https://www.inngest.com/docs/guides/throttling **[endereço não aberto nesta fase; conferir]**
- Idempotência (24 h): https://www.inngest.com/docs/guides/handling-idempotency
- Cron com fuso: https://www.inngest.com/docs/guides/scheduled-functions
- Deploy na Vercel / timeouts / checkpointing: https://www.inngest.com/docs/deploy/vercel
- Vercel Workflows (preço/GA): https://vercel.com/docs/workflows/pricing
- Trigger.dev: https://trigger.dev/pricing
- Vercel — duração de funções (Pro: padrão 300 s, máx. 800 s): https://vercel.com/docs/functions/configuring-functions/duration
