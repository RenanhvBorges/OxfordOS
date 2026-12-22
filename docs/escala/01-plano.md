# 01 — Plano das Fases 1 a 7

> Base: [00-diagnostico](00-diagnostico.md) e ADRs em [adr/](adr/). Tamanho relativo: **P** (pequeno) · **M** · **G** · **GG**. Sem datas: cada fase termina em PR rascunho e aguarda aprovação.

## Regras de todas as fases

- Branch `escala/fase-N-<nome>` a partir do `main` atualizado; PR em rascunho; nunca merge pelo agente.
- Fim de fase: `/verificar` (lint + tipos + build), testes verdes, revisão por `revisor-codigo`, `revisor-seguranca-rbac` e, se houver migração, `revisor-migracoes`.
- Schema só via `/nova-migracao`; migração sempre compatível com o código da versão anterior (expandir → migrar → contrair).
- Mudança de comportamento atrás de flag; Oxford é a primeira org e não pode parar.
- Testes nunca chamam Meta, Google, Shopify ou provedores de IA reais.

## Visão geral

| Fase | Nome | Tamanho | Depende de | Entrega principal |
|---|---|---|---|---|
| 1 | Rede de segurança | M | — | testes, CI de PR, Sentry, logger, migração só em produção |
| 2 | Multi-tenancy de dados | GG | 1 | `organizations`, `organization_id` + RLS, `withTenant`, papel app |
| 3 | Estrutura e marca configuráveis | G | 2 | cargos/áreas/expediente/marca por org, modelos "Oxford" e "Agência enxuta" |
| 4 | Jobs e filas | G | 2 (3 desejável) | Inngest com concorrência por org; fim do GitHub Actions/`after()` para jobs |
| 5 | Integrações por organização | GG | 2, 4 + aprovações externas | OAuth Meta/Google/Shopify por org; modo legado Oxford |
| 6 | Autoatendimento | G | 2, 3, 4 | cadastro, trial, convite por e-mail, console da plataforma |
| 7 | Endurecimento e escala | M | todas | carga, custos, polling, alertas, contrair colunas antigas |

## Fase 1 — Rede de segurança (M)

- Vitest + testes de unidade de `scope.ts`, `session.ts` (`can`), `crypto.ts`, `business-hours.ts`, `dates.ts`.
- Testes de integração com Postgres efêmero (container no CI) para serviços críticos.
- Workflow de CI em PR: lint, tipos, testes, `build:app`, `drizzle-kit check`.
- **Migração só no deploy de produção** (`VERCEL_ENV === "production"`), previews sem migrar ou em branch do Neon (corrige R1).
- Sentry + logger estruturado (ADR-0007), sem PII.
- Remover avisos de lint existentes (9).
- **Rollback**: reverter PR; nada de schema.

## Fase 2 — Multi-tenancy de dados (GG)

Sequência detalhada em [ADR-0003](adr/0003-migracao-sem-downtime.md). Em sub-PRs:
1. Tabelas de plataforma + org Oxford (UUID fixo) + `organization_members` copiado de `users`.
2. `organization_id` com default Oxford nas 42 tabelas + FKs `NOT VALID` → `VALIDATE`.
3. `withTenant` + `lib/db/system.ts` + refatorar os 56 arquivos (por domínio: tarefas, clientes, portal, chat, agentes, ads) + lint contra `db` cru.
4. RLS `ENABLE`+`FORCE` + políticas + papel `oxfordos_app` + teste de schema + testes de isolamento A×B.
5. Troca de `DATABASE_URL` para o papel app (operação do dono, com rollback = voltar a variável).
6. Contrair default (falha fechada).
- **Ensaio** de cada migração numa branch do Neon copiada de produção.
- **Rollback**: ver tabela do ADR-0003.

## Fase 3 — Estrutura e marca configuráveis (G)

- Tabelas de configuração por org: áreas, mapeamento cargo→área/head, cargos com escopo por cliente, expediente/feriados/fuso, nome/logo/cores.
- `lib/rbac.ts`, `lib/org.ts`, `lib/scope.ts` passam a ler a configuração da org; o "Modelo Oxford" reproduz exatamente as constantes atuais (teste de equivalência).
- Modelos "Oxford" (padrão) e "Agência enxuta" aplicáveis a orgs novas.
- Textos "Oxford" (diagnóstico §4.2) → nome da org ou nome do produto. Cookies e salt **não** mudam.
- **Rollback**: flag por org volta a usar as constantes de código.

## Fase 4 — Jobs e filas (G)

- Inngest ([ADR-0002](adr/0002-fila-de-jobs.md)): dispatchers por cron (fuso São Paulo) → evento por org; concorrência e throttle por org.
- Migrar: SLA, recorrências, agendamentos e tarefas de agentes, resposta de agente no chat, sync de anúncios (agendado).
- Redesenho do sync do Google para reduzir consultas (série diária única → períodos derivados) — R10.
- Job de rotação de chaves ([ADR-0004](adr/0004-cifra-com-versao-de-chave.md)).
- **Paralelo**: rotas `/api/cron/*` e workflows continuam até paridade; desligar por flag.
- **Rollback**: desligar flag do job na fila; cron antigo volta a valer.

## Fase 5 — Integrações por organização (GG)

- Credenciais por `(organization_id, platform)`; remover fallback silencioso para env (R6); modo legado Oxford atrás de flag.
- **Meta**: Facebook Login for Business (token de usuário do sistema do cliente — BISU), permissões `ads_read` (e `ads_management` só para agentes).
- **Google Ads**: OAuth por org, MCC por org; acesso via projeto Google Cloud aprovado.
- **Shopify**: app com distribuição pública (revisão) para lojas de várias orgs; loja única globalmente.
- Agentes continuam isolados (CLAUDE.md regra 5), agora com limites por org.
- **Rollback**: flag por org volta ao modo legado (só Oxford).

## Fase 6 — Autoatendimento (G)

- Cadastro de agência (e-mail + senha) com verificação de e-mail (Resend, [ADR-0006](adr/0006-provedor-de-email.md)), Turnstile e rate limit (Upstash).
- Trial com `trial_ends_at`; status trial/ativa/suspensa/cancelada; plano atribuído no **console da plataforma** (sem gateway — D4).
- Portal com slug ([ADR-0005](adr/0005-url-do-portal-multi-tenant.md)); rotas legadas mantidas.
- Troca de organização ativa na UI para usuários com várias orgs.
- Termos de uso e política de privacidade publicados (texto é do dono/jurídico).
- **Rollback**: flag de cadastro público desligada (só orgs criadas no console).

## Fase 7 — Endurecimento e escala (M)

- Teste de carga em branch do Neon; medir custo do polling (chat 4 s, notificações 60 s) e decidir.
- Alertas (erro, fila, sync), backups/restauração testados, runbooks.
- Contrair: apagar `users.is_admin/is_active`, rotas de cron antigas, env legados.
- Revisão de LGPD: inventário de dados por fornecedor, exclusão de org.
- **Rollback**: cada contração só depois de uma versão inteira sem uso.

## Plano de migração da Oxford (resumo)

1. Fase 1 protege produção (sem migração em preview; Sentry ligado).
2. Fase 2 cria a org Oxford com UUID fixo e preenche `organization_id` por default (sem UPDATE, sem parada).
3. App passa a usar `withTenant` com a org Oxford enquanto ainda conecta como dono (RLS sem efeito) → comportamento idêntico.
4. Liga RLS; troca a conexão para o papel app numa janela de baixo uso; rollback = voltar variável.
5. Fases 3 e 5 mantêm a Oxford no "Modelo Oxford" e no modo legado de integrações até ela migrar por escolha.
6. Links de portal já enviados continuam funcionando.

## Pré-requisitos externos — o que o dono faz e quando

Nada aqui é feito pelo agente. Valores de variáveis são gerados nos painéis; **não** os cole no chat.

| # | Quando (antes da fase) | O quê | Onde | Observação |
|---|---|---|---|---|
| E1 | Fase 1 | Assinar **Vercel Pro** (US$ 20/mês por assento) | vercel.com → Settings → Billing | Função até 800 s (Hobby: 300 s), assentos para a equipe e deploy sem o bloqueio por autor de commit citado no README. Fixar região `gru1` no `vercel.json` |
| E2 | Fase 1 | Confirmar região do projeto Neon e plano; subir para plano pago (**Launch**) e ajustar **restore window para 7 dias** | console.neon.tech → Project settings | Se o projeto não estiver em São Paulo (`aws-sa-east-1`), mover exige novo projeto — decidir na Fase 1 |
| E3 | Fase 1 | Configurar a integração Neon ↔ Vercel para **criar branch por preview** | Vercel → Integrations → Neon | Sem isso, preview usa o banco de produção |
| E4 | Fase 1 (urgente) | Verificar no **Google Cloud Console** que o projeto do OAuth client do Google Ads está aprovado para produção (developer token aposentado em 09/09/2026) | console.cloud.google.com + Centro de API do Google Ads | Se o sync atual estiver falhando, é aqui |
| E5 | Fase 1 | Criar conta **Sentry** (escolher região UE ou EUA — irreversível) e projeto Next.js | sentry.io | Passar DSN como variável na Vercel |
| E6 | Fase 2 | Após a migração do papel: definir senha/login do `oxfordos_app` por SQL e cadastrar nova `DATABASE_URL` na Vercel | Neon SQL Editor + Vercel env | Runbook com comandos exatos virá na Fase 2 |
| E7 | Fase 4 | Criar conta **Inngest**, app de produção; plano Pro quando passar do free | inngest.com | Chaves `INNGEST_EVENT_KEY`/`INNGEST_SIGNING_KEY` via integração da Vercel |
| E8 | Fase 5 (iniciar já: processo longo) | **Meta**: verificação da empresa no Business Manager; App Review para `ads_read` (e `ads_management`) com acesso avançado; screencast ≥ 1080p; URL de política de privacidade e instruções de exclusão de dados | developers.facebook.com → App → App Review | Manter acesso exige uso mínimo e taxa de erro baixa (números divergentes na doc — a confirmar) |
| E9 | Fase 5 | **Google Ads**: pedir nível **Basic** ou **Standard** de acesso (Basic exige verificação de marca) | Centro de API do Google Ads / Cloud | Nível define cota diária (R10) |
| E10 | Fase 5 | **Shopify**: confirmar tipo de distribuição do app atual; se custom, criar app público (pode ser "unlisted") e submeter revisão; pedir `read_all_orders` se precisar de mais de 60 dias | partners.shopify.com | Pedidos são dados protegidos de cliente (revisão própria) |
| E11 | Fase 6 | Conta **Resend**, domínio de envio na região `sa-east-1`, registros DNS (SPF/DKIM/DMARC) do painel | resend.com + provedor de DNS | |
| E12 | Fase 6 | **Cloudflare Turnstile** (site key/secret) e **Upstash Redis** (São Paulo) | dash.cloudflare.com, console.upstash.com | |
| E13 | Fase 6 | Domínio/nome do produto da plataforma, termos de uso e política de privacidade | — | Decisão de negócio/jurídica |

## Riscos de plano

- Fase 5 depende de aprovações de terceiros sem prazo garantido → começar E8–E10 cedo; Fase 6 pode sair com integrações só no modo legado.
- Fase 2 é a mais arriscada; dividida em sub-PRs pequenos, cada um ensaiado em branch do Neon.
