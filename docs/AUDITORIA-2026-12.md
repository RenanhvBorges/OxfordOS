# Auditoria técnica — OxfordOS (dez/2026)

Objetivo: avaliar se o OxfordOS está pronto para ser vendido a outras agências
(implantação R$ 3.000 + manutenção R$ 750/mês) e o que falta.

Escopo verificado: código-fonte completo (~12,5 mil linhas), schema e migrações,
autenticação/autorização, integrações Meta/Google, build, lint, typecheck e
`npm audit`. **Não verificado**: configuração real da Vercel/Neon (variáveis,
plano, região, backups), UX visual rodando o app e testes de carga.

---

## Status da Fase 0 (atualizado)

| Item | Status |
|---|---|
| S1 Dependências (`next` 16.5.0, `better-auth` 1.7.30, `npm audit fix`) | ✅ Restam 4 moderadas no `esbuild` do `drizzle-kit` (ferramenta de migração, não roda no app) |
| S2 IDOR remover link | ✅ |
| S3 IDOR enviar entregável | ✅ |
| S4 Tokens em hash (com migração dos existentes) | ✅ |
| S5 Rate limit persistente + senha mínima 10 | ✅ · 2FA ficou para a Fase 1 |
| S6 Migração só em produção | ✅ no código · ⚠️ Preview ainda usa o banco de produção na Vercel (ver IMPLANTACAO.md) |
| S7 Open redirect | ✅ |
| S8 Cabeçalhos de segurança | ✅ (CSP sem nonce) |
| S9 URLs só https | ✅ |
| S10 Chave de cifragem versionada + rotação | ✅ |
| S11 Validação de enums/tamanhos | ✅ nas actions principais |
| S12 IDOR sincronizar integração | ✅ |
| **Novo:** loop infinito com recorrência forjada | ✅ |
| Aceite de convite e exclusão de tarefa em transação | ✅ |
| Troca de senha (Minha conta) | ✅ |
| Banco por agência: `agency_settings` + `npm run agency:setup` + guia | ✅ |
| Monitoramento: log JSON + alerta por webhook | ✅ · Sentry opcional depois |
| Backups/PITR | ⏳ confirmar no plano Neon |

---

## Veredito

**Ainda não está pronto para vender a terceiros.** O código é de boa qualidade
para um MVP interno, mas faltam três coisas para virar produto:

1. **Produtização** — o app é "da Oxford": marca, organograma, cargos e áreas
   estão fixos no código. Vender "customizado" hoje significa um fork por
   cliente, o que torna R$ 750/mês de manutenção inviável em escala.
2. **Segurança** — há falhas corrigíveis em poucos dias (dependências com CVEs
   críticos, 3 falhas de autorização, open redirect, tokens em texto puro).
3. **Operação e LGPD** — sem testes, CI, monitoramento, recuperação de senha,
   e-mail, nem a parte jurídica de proteção de dados (você vira operador de
   dados de terceiros).

Estimativa grosseira (1 dev focado): **4 a 8 semanas** até a primeira venda com
segurança. É uma estimativa, não uma certeza: depende de quanta customização
cada agência vai exigir.

---

## O que está bom (manter)

- TypeScript estrito, `tsc` sem erros, build de produção passa, lint só com 9 avisos (imports não usados).
- Separação real entre Modo Interno (Better Auth) e Modo Cliente (sessão própria).
- Autorização checada no servidor (server actions + páginas), não só no proxy.
- Permissões orientadas a dados (cargo → permissão editável pela UI).
- Máquina de estados de tarefas; aprovação do cliente em transação, com update condicional (sem decisão dupla) e **log imutável por trigger no Postgres**.
- Credenciais de anúncios cifradas (AES-256-GCM); OAuth do Google com `state` anti-CSRF; Meta com `appsecret_proof`.
- Cadastro público desabilitado; acesso só por convite; tokens gerados com `randomBytes(32)`.
- Busca com escape de `%`/`_`; Drizzle evita SQL injection.

---

## 1. Cibersegurança

### 🔴 Crítico / Alto

| # | Achado | Onde | Correção |
|---|---|---|---|
| S1 | **Dependências com CVEs críticos**: `next` (bypass de Middleware/Proxy, DoS), `better-auth` (crítico), além de `sharp`, `postcss`, `zod`, `nanoid` (altos). 14 vulnerabilidades no total. | `package.json` | Atualizar `next`, `better-auth` e rodar `npm audit fix`; testar. O bypass do proxy tem impacto reduzido aqui porque as páginas checam sessão de novo, mas precisa ser corrigido. |
| S2 | **IDOR — remover link de qualquer tarefa**: a action checa permissão na `taskId`, mas apaga o `linkId` sem verificar se o link pertence àquela tarefa. Quem edita uma tarefa própria consegue apagar links de qualquer tarefa da empresa. | `src/app/(interno)/tarefas/actions.ts:220-227` | Filtrar `delete` por `linkId AND taskId`. |
| S3 | **IDOR — enviar entregável de qualquer cliente**: `sendDeliverableAction` só checa a permissão `entregaveis.enviar_cliente`, não o escopo do cliente/tarefa. Um PM restrito pode enviar para aprovação entregáveis de clientes que não são dele. | `src/app/(interno)/tarefas/deliverable-actions.ts:67-77` | Carregar o entregável, validar `canAccessClient` / `canViewTask`. |
| S4 | **Tokens em texto puro no banco**: magic links, sessões do portal e convites ficam gravados como estão. Um vazamento do banco (backup, dump, acesso indevido) permite entrar como qualquer cliente. | `client-auth.ts`, `invitations.ts`, schema | Gravar só o hash SHA-256 do token; comparar pelo hash. |
| S5 | **Sem rate limit efetivo no login** (provável): o Better Auth usa limite em memória por padrão; na Vercel (serverless) a memória não é compartilhada entre instâncias, então a proteção contra força bruta tende a ser fraca. Senha mínima de 8 caracteres, sem 2FA. | `src/lib/auth.ts` | Rate limit com armazenamento no banco ou Redis (Upstash); 2FA (plugin do Better Auth) para admins; bloqueio após N tentativas. |
| S6 | **Migrações rodam em todo build, inclusive Preview**. Se os deploys de Preview usam o mesmo `DATABASE_URL` da produção, um branch qualquer altera o banco de produção antes do merge. (Não consegui verificar a config da Vercel.) | `package.json` (`build`), `migrate-on-build.ts` | Migrar só quando `VERCEL_ENV=production`; banco separado (branch Neon) para Preview. |

### 🟡 Médio

| # | Achado | Onde | Correção |
|---|---|---|---|
| S7 | **Open redirect no login**: `?next=https://site-falso.com` redireciona para fora após o login (vetor de phishing). | `src/app/(auth)/login/page.tsx:29` | Aceitar só caminhos que começam com `/` e não com `//`. |
| S8 | **Sem cabeçalhos de segurança** (CSP, HSTS, X-Frame-Options, Referrer-Policy). A página de aprovação do portal pode ser embutida em iframe (clickjacking). | `next.config.ts` | Adicionar `headers()` com CSP, `frame-ancestors 'none'`, HSTS etc. |
| S9 | **URLs de links não validadas** (tarefas e entregáveis mostrados ao cliente). O React 19 bloqueia `javascript:`, mas links de phishing ou esquemas estranhos passam. | `addLinkAction`, `createDeliverableAction` | Aceitar só `https://` (opcionalmente lista de domínios: Drive, Figma, Canva…). |
| S10 | **Chave de cifragem**: cai para `BETTER_AUTH_SECRET` se `ENCRYPTION_KEY` faltar; salt fixo; sem versionamento de chave (trocar a chave = perder todas as credenciais). | `src/lib/crypto.ts:19-24` | Exigir `ENCRYPTION_KEY` própria; prefixo de versão no ciphertext; script de rotação. |
| S11 | **Sem validação de entrada centralizada**: nenhum limite de tamanho nos campos (título, briefing, comentários), enums aceitos como string livre em alguns pontos. | server actions | Schemas Zod por action (o Zod já está nas dependências transitivas). |
| S12 | **IDOR leve — sincronizar integração de outro cliente**: checa acesso ao `clientId`, mas sincroniza qualquer `integrationId`. Impacto baixo (só dispara coleta). | `integration-actions.ts:100-112` | Validar que a integração pertence ao `clientId`. |

### 🟢 Baixo
- Aceite de convite não é transacional: uma falha no meio deixa um usuário criado sem cargos e o convite inutilizável.
- Desativar usuário não apaga as sessões (mitigado: `getCurrentUser` relê `is_active` do banco a cada request).

---

## 2. Proteção de dados (LGPD)

Ao vender para agências, **você passa a ser operador** de dados pessoais
(colaboradores da agência e contatos dos clientes dela), e a agência é a
controladora. Hoje não existe:

- **Contrato de operador / DPA** com cada agência (obrigações, sub-operadores Vercel/Neon, incidentes).
- **Termos de uso e política de privacidade** do produto.
- **Transferência internacional**: Vercel e Neon provavelmente hospedam fora do Brasil (verificar região). Isso exige cláusula específica (art. 33 da LGPD).
- **Direitos do titular**: não há exportação nem exclusão de dados. O log de aprovação é imutável por design: precisa de uma política documentada (base legal de "exercício regular de direitos" e prazo de retenção).
- **Retenção**: snapshots de métricas, sessões, magic links e atividade crescem para sempre.
- **Log de acesso administrativo**: quem viu ou alterou o quê (além da atividade de tarefas).
- **Plano de resposta a incidentes** (prazo de comunicação à ANPD e à agência).

Recomendo validar com um advogado de proteção de dados. Isso é escopo jurídico, não só técnico.

---

## 3. Arquitetura e escalabilidade do modelo de negócio

### O problema central: o app é single-tenant e "Oxford-shaped"
- **Não há conceito de organização/tenant** no banco. Todos os dados pertencem implicitamente à Oxford.
- **Marca fixa no código**: "Oxford" aparece em 29 arquivos (textos, logos, nome do cookie, cores).
- **Organograma fixo no código**: cargos (`rbac.ts`), áreas (`TASK_AREA`), mapeamento Head→áreas (`org.ts`), cargos com escopo por cliente (`scope.ts`). Outra agência com outras áreas ou cargos exige mudar código.
- **Integrações**: o app usa o developer token do Google e o app da Meta da Oxford. Para outras agências, provavelmente cada uma precisa da própria conexão. Verificar também os termos: o Google Ads exige acesso *Standard* declarado como ferramenta para terceiros, e a Meta pode exigir *App Review* / acesso avançado. **Isso precisa de checagem, não é certeza.**

### Recomendação de modelo (curto prazo)
**Um único código, uma instância por agência** (projeto Vercel + banco Neon
próprios), **sem fork**. Toda customização vira **configuração**:
- Marca: nome, logo, cores e domínio via env/tabela `settings`.
- Organograma: áreas, cargos e regras de escopo em tabelas editáveis pelo admin (hoje parte já é dado, parte é código).
- Script de provisionamento: cria projeto, banco, envs, migra, faz seed e cria o admin.
- Deploy em lote: um merge na `main` atualiza todas as instâncias.

Vantagens: isolamento total de dados (bom para LGPD e para vender), pouco
refactor. Quando passar de cerca de 10 a 15 agências, avaliar o multi-tenant
real (coluna `organization_id` + Row Level Security no Postgres).

**Regra de ouro:** "personalizado" = configuração + módulos ligáveis. Nunca
uma branch por cliente.

---

## 4. Operacionalidade

| Item | Situação | Necessário |
|---|---|---|
| Testes automatizados | **Zero** (Playwright instalado, sem testes) | Testes das regras de escopo/permissão (unitários) + E2E dos fluxos críticos (login, criar tarefa, aprovar no portal) |
| CI | Inexistente (sem `.github/`) | GitHub Actions: lint, tsc, testes, audit em todo PR |
| Monitoramento de erros | Nenhum (só `console.error`) | Sentry ou similar, por instância |
| Logs/observabilidade | Nenhum estruturado | Logs com id de request; alertas de falha de sync |
| Backups | Depende do plano Neon (não verificado) | Confirmar PITR; teste de restauração documentado |
| Ambiente de staging | Não há | Instância de homologação antes de atualizar as agências |
| **Recuperação de senha** | **Não existe** (nem e-mail, nem reset pelo admin) | Reset pelo admin (curto prazo) + e-mail transacional (Resend/SES) |
| Notificações | Nenhuma (sem e-mail/WhatsApp) | O cliente não sabe que há algo para aprovar: é uma lacuna grande de produto |
| Jobs em segundo plano | Recorrência roda "pegando carona" em requests | Vercel Cron para recorrência e sync de anúncios |
| Fuso horário | UTC-3 fixo; colunas `timestamp` sem fuso | `timestamptz` + fuso por organização |
| Paginação | Listas sem limite (Gantt limitado a 500) | Paginação/virtualização nas listas |
| Documentação | README e PRD bons | Runbook de implantação, de suporte e de incidente |

---

## 5. Hospedagem e custos (verificar)

- **Vercel Hobby proíbe uso comercial**. Para vender, use o plano Pro (cobrado por membro) e, idealmente, um *team* com um projeto por agência.
- **Neon**: um projeto por agência; o plano gratuito tem limites de computação e de histórico de backup.
- Some por agência: Vercel + Neon + Sentry + e-mail + domínio. Estimo algo na faixa de R$ 100–300/mês por instância, dependendo dos planos (**estimativa, confirme nos preços atuais**). Isso consome parte relevante dos R$ 750.
- Região: escolher `gru1`/São Paulo na Vercel e região próxima no Neon, se disponível (latência e LGPD).

---

## 6. Lógica de código (observações)

- `deleteTask` e o aceite de convite fazem vários writes sem transação.
- Recorrência: 1 query por série (N+1). Ok hoje, lento com centenas de séries.
- `approval_log` tem FK `restrict` para `deliverables`, que faz cascade a partir de `clients`: excluir um cliente com aprovações vai falhar. Hoje não há exclusão de cliente, mas é preciso definir a regra antes de oferecer "apagar dados".
- Campos de verba (`budget`) como texto livre: impede relatórios financeiros.
- 9 avisos de lint (imports não usados): limpeza trivial.

---

## 7. Padrão "nível Apple": o que falta além do técnico

Não avaliei a UI rodando, então este item é parcial. Itens objetivos:
- Onboarding guiado da agência (primeiro acesso, importar clientes/equipe).
- Notificações e e-mails transacionais com a marca da agência.
- Estados vazios, carregamento e erro consistentes; acessibilidade (WCAG AA).
- Página de status/SLA, canal de suporte, changelog.
- Métricas de produto (uso por agência) para justificar a mensalidade.

---

## Plano recomendado

**Fase 0 — Bloqueadores de segurança (≈1 semana)**
1. Atualizar `next`, `better-auth` e demais dependências vulneráveis.
2. Corrigir S2, S3, S7 e S12.
3. Hash dos tokens (S4); cabeçalhos de segurança (S8); validação de URL (S9).
4. Rate limit persistente + 2FA para admin (S5).
5. Migrações só em produção + banco separado para Preview (S6).
6. Sentry + confirmar backups/PITR.

**Fase 1 — Produtização (≈2–4 semanas)**
1. White-label por configuração (marca, domínio, cores).
2. Organograma configurável (áreas, cargos, regras de escopo no banco).
3. Reset de senha + e-mail transacional + notificação de aprovação pendente.
4. Script de provisionamento de instância + deploy em lote + staging.
5. CI com lint/tsc/testes; testes das regras de permissão e E2E dos fluxos críticos.
6. Vercel Cron para recorrência e sync.

**Fase 2 — Jurídico/LGPD (em paralelo, com advogado)**
Contrato de operador/DPA, termos, política de privacidade, exportação/exclusão,
retenção, log de acesso administrativo, plano de incidentes.

**Fase 3 — Escala (a partir de cerca de 10 agências)**
Avaliar multi-tenant com RLS, observabilidade centralizada, paginação,
`timestamptz`/fuso por organização.
