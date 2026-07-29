# OxfordOS — Planejamento de Desenvolvimento (MVP)

**Base:** [PRD v1.0](./PRD.md) · **Status:** proposta para validação · **Data:** Julho/2026

Este documento consolida: (1) a análise do PRD, (2) as dúvidas abertas que precisam de resposta, (3) a proposta de stack e arquitetura, (4) o modelo de dados inicial e (5) o roadmap de desenvolvimento em fases.

---

## 1. Análise do PRD — entendimento consolidado

O critério de priorização está explícito e será respeitado em toda decisão deste plano:

> "Se o OxfordOS falhar em ser um bom quadro de tarefas/projetos para quem opera no dia a dia, o resto do produto perde sentido."

**Núcleo (constrói primeiro):** gestão de tarefas 5W2H com dois eixos de organização (cliente/projeto × área/fila), dashboard universal "Minhas Tarefas", hierarquia de visibilidade sem microgerenciamento.

**Camadas em cima do núcleo (nesta ordem de dependência):**
1. Usuários, cargos e permissões orientadas a dados (pré-requisito de tudo).
2. Fluxo de status e aprovações (gera os itens que o Modo Cliente consome).
3. Dashboards gerenciais agregados (semáforo verde/amarelo/vermelho).
4. Sistema Head: SOS, auditoria por amostragem, indicadores de treinamento.
5. Modo Cliente: portal isolado com dashboard, fila de aprovação e log imutável.
6. Integrações read-only (Meta Ads, Google Ads) alimentando dashboards.

**Restrições não negociáveis capturadas:**
- App é fonte da verdade para tarefas/aprovações/histórico; espelho read-only para performance externa.
- Log de aprovação imutável (sem edição/exclusão, nem por Admin).
- Visão gerencial acima do PM é sempre agregada; drill-down só por ação deliberada.
- Cliente nunca abre tarefa, nunca conversa dentro do app.
- App nunca escreve nas plataformas de anúncio.
- Simplicidade > configurabilidade.

---

## 2. Dúvidas abertas

> **✅ Decisões registradas em 19/07/2026 (respostas do Renan):**
>
> - **D1 — Subtarefas:** existem. Implementação com 1 nível (tarefa → subtarefas).
> - **D2 — Status:** default aprovado. `A Fazer → Em Execução → [Em Aprovação Cliente] → Aprovada/Reprovada → Concluída` + `Bloqueada`, com flag "requer aprovação do cliente".
> - **D3/D4 — Aprovação:** o cliente aprova somente **entregáveis** (entidade própria, que pode nascer do resultado de tarefas da equipe). Sem gate de aprovação interna obrigatório no MVP.
> - **D5 — Mídia:** criativos/vídeos ficam no **Google Drive**; o autor cola o link do Drive no entregável para o cliente visualizar. **Sem storage próprio de mídia no MVP** (R2 removido da stack).
> - **D6 — Recorrência:** default aprovado (instâncias atrasadas acumulam).
> - **D7 — Cliente/Projeto:** 1 cliente = 1 projeto único, que engloba tarefas de tráfego, design, landing page, copy, criativos etc. (as áreas cruzam dentro do mesmo projeto).
> - **D8 — Admin:** CEO, fundadores e COO são os admins (flag `is_admin` atribuída a esses usuários).
>
> **Pendente:** D9–D14 (respostas até as fases correspondentes) e **D12 (acesso às APIs Meta/Google — verificar com urgência)**.

### 2.1 Críticas — ~~bloqueiam a modelagem de dados~~ ✅ RESPONDIDAS (ver decisões acima)

| # | Dúvida | Impacto | Proposta de default (se não houver objeção) |
|---|---|---|---|
| D1 | **Existem subtarefas?** O princípio 2 menciona "nível de subtarefa", mas a seção 5 não as define. | Modelo de dados da entidade Tarefa | Sim, 1 nível apenas (tarefa → subtarefas), sem recursão |
| D2 | **Quais são os status de tarefa?** O PRD descreve o fluxo de aprovação mas não a máquina de estados completa. | Coração do board | `A Fazer → Em Execução → [Em Aprovação Cliente] → Aprovada/Reprovada → Concluída` + `Bloqueada` (via SOS). Nem toda tarefa passa por aprovação de cliente — flag "requer aprovação do cliente" na criação |
| D3 | **Existe aprovação interna antes da do cliente?** A seção 7 cita a permissão "aprovar criativo internamente". | Fluxo de status | MVP: não há etapa interna obrigatória (Head não é aprovador, PM decide quando enviar ao cliente). A permissão fica no sistema mas sem gate obrigatório |
| D4 | **Entregável = tarefa ou entidade própria?** O cliente aprova "criativos, campanhas e ações" — isso é a própria tarefa mudando de status ou um objeto anexado à tarefa? | Modelo de aprovação + log | Entidade `Aprovação` ligada à tarefa: carrega título voltado ao cliente, descrição e anexos (o cliente nunca vê o 5W2H interno) |
| D5 | **Aprovação envolve arquivos?** Criativos são imagens/vídeos — o cliente precisa visualizá-los no portal, o que exige upload e storage de mídia. | Infra (storage) + escopo | Sim: upload de anexos em tarefas e aprovações (imagem, vídeo, PDF), com storage S3-compatível |
| D6 | **Recorrência: comportamento exato.** Gera nova instância a cada ciclo? O que acontece se a anterior não foi concluída (acumula ou substitui)? | Motor de recorrência | Gera instância N dias antes do prazo; instâncias atrasadas acumulam (ficam visíveis como atrasadas, não somem) |
| D7 | **"Cliente" e "Projeto" são a mesma coisa no MVP?** O PRD usa "cliente/projeto" sempre junto. Um cliente pode ter múltiplos projetos? | Eixo principal de organização | MVP: 1 cliente = 1 projeto (entidade única `Cliente`). Campo "projeto" separado fica para v2. Existirão também "projetos internos" da Oxford (sem cliente) |
| D8 | **Quem é o Admin?** Cargo próprio, flag no usuário, ou é o CEO/COO? | Modelo de permissões | Flag `is_admin` no usuário, independente de cargo (permissão total + gestão de cargos/permissões/usuários) |

### 2.2 Importantes — precisam de resposta até a fase correspondente

| # | Dúvida | Fase | Proposta de default |
|---|---|---|---|
| D9 | **Regra do semáforo gerencial:** o que torna um cliente/setor verde, amarelo ou vermelho? % de tarefas no prazo? Atrasos críticos? | Fase 3 | Verde: 0 tarefas atrasadas · Amarelo: ≥1 atrasada < 3 dias · Vermelho: ≥1 atrasada ≥ 3 dias ou aprovação parada > 5 dias. Regra fixa no MVP (simplicidade > configurabilidade) |
| D10 | **Notificações: quais canais?** "App notifica o cliente automaticamente" — e-mail? WhatsApp (via API paga)? Só in-app? | Fase 4 | MVP: e-mail transacional + sino in-app. WhatsApp fica fora (custo/complexidade de API oficial) |
| D11 | **Dashboards de performance: quais métricas exatamente?** Meta/Google Ads têm centenas. O que o cliente e o gestor precisam ver? | Fase 5 | Investimento, impressões, cliques, CTR, CPL/CPA, conversões, ROAS — por período e por campanha. Validar com os gestores de tráfego |
| D12 | **Acesso às APIs de anúncio:** a Oxford já tem app aprovado na Meta (Marketing API) e Google Ads API (developer token)? O processo de aprovação da Meta pode levar semanas — se não existe, iniciar já. | Fase 5 (mas agir cedo) | Verificar imediatamente; se necessário, dashboards do MVP começam com upload manual/planilha enquanto a aprovação corre |
| D13 | **Auditoria de sistema (audit trail):** o PRD fala em "auditoria" de qualidade (Head) e log imutável de aprovações. Precisamos também de trilha de auditoria geral (quem alterou o quê em qualquer tarefa)? | Fase 2 | Sim, log de atividades por tarefa (barato de fazer desde o início, caro de retrofitar) |
| D14 | **Migração:** vamos importar tarefas/histórico do ClickUp ou começar do zero? | Go-live | Começar do zero; ClickUp fica como arquivo morto |

### 2.3 Técnicas — posso decidir sozinho, mas prefiro validar

| # | Dúvida | Proposta |
|---|---|---|
| D15 | **Stack** | Ver seção 3 — Next.js + PostgreSQL (detalhado abaixo) |
| D16 | **Hospedagem** | Vercel + Neon (Postgres) + Cloudflare R2 (mídia) — custo baixo, zero DevOps. Alternativa: VPS único com Docker se preferirem controle/custo fixo |
| D17 | **Separação Modo Cliente/Interno** | Mesma aplicação, subdomínios distintos (`app.oxford...` e `portal.oxford...`), sessões e middlewares independentes, cliente jamais recebe token do modo interno. Duas aplicações fisicamente separadas seria over-engineering para o MVP |
| D18 | **Login do cliente** | Magic link por e-mail (sem senha) — menos fricção e menos suporte. Colaboradores: e-mail + senha com convite por e-mail |
| D19 | **Escala esperada** | Assumo ~10-30 colaboradores e ~10-50 clientes nos próximos 12 meses. Se for muito diferente, avisar (muda pouco a arquitetura, mas valida as escolhas de infra) |

### 2.4 Decisão pós-MVP

| # | Data | Decisão |
|---|---|---|
| D20 | Após Fase 5 | **A plataforma não envia e-mail.** Revoga a parte de entrega por e-mail de D10 e D18. Convites de colaborador e magic links do portal do cliente são gerados na UI e **copiados manualmente** por quem tem permissão, para entrega pelo canal que a Oxford já usa (WhatsApp etc.) — sem provedor de e-mail transacional (Resend não é mais usado). O login self-service do portal por e-mail foi removido: sem verificação de posse da caixa, exibir/enviar o link a partir de um e-mail digitado livremente seria uma falha de autenticação. O endereço de e-mail continua sendo usado como identificador (login interno, campo de contato do cliente) — só não é mais um canal de envio. |

---

## 3. Stack técnica proposta

Critérios: time pequeno, velocidade de entrega, um único codebase, ecossistema maduro, fácil de contratar/manter.

| Camada | Escolha | Justificativa |
|---|---|---|
| Framework | **Next.js 15 (App Router) + TypeScript** | Full-stack em um codebase; SSR para dashboards; route groups separam modo interno/cliente; maior ecossistema React |
| UI | **Tailwind CSS + shadcn/ui** | Velocidade de construção de UI de produto (boards, tabelas, modais) com qualidade consistente |
| Banco | **PostgreSQL** | Relacional (hierarquia, permissões, integridade); triggers para imutabilidade do log; JSONB para payloads de métricas externas |
| ORM | **Drizzle ORM** | Type-safe, migrações versionadas, SQL transparente |
| Auth | **Better Auth** (ou Auth.js) | E-mail/senha + convites para interno; magic link para clientes; controle total das sessões nos dois modos |
| Jobs/recorrência | **Vercel Cron ou pg_cron** + tabela de agendamento | Motor de recorrência de tarefas e sync periódico das APIs de anúncio |
| Storage de mídia | **Google Drive (links)** — decisão D5 | Mídias ficam no Drive da Oxford; o app armazena apenas os links. Sem storage próprio no MVP |
| E-mail | **Resend** | Convites, notificações de aprovação, magic links |
| Cache de métricas | Tabela Postgres com TTL (sync via cron) | Requisito não-funcional: dashboard não pode quebrar se a API externa falhar — servimos sempre o último snapshot + timestamp "atualizado em" |
| Testes | Vitest + Playwright | Unidade para permissões/recorrência (lógica crítica); E2E para fluxos de aprovação |

**Imutabilidade do log de aprovações (requisito não-funcional §9):** tabela append-only no Postgres com trigger `BEFORE UPDATE OR DELETE ... RAISE EXCEPTION` e revogação de `UPDATE/DELETE` do role da aplicação. Garantia no banco, não na aplicação.

**Permissões orientadas a dados (§9):** tabelas `cargo`, `permissao`, `cargo_permissao` — o Admin edita pela UI, sem deploy. Usuário multi-cargo = união das permissões (conforme §7).

---

## 4. Modelo de dados inicial (entidades)

```
users               (id, nome, email, senha_hash, is_admin, ativo, criado_em)
roles               (id, nome, descricao)                      -- cargos
user_roles          (user_id, role_id)                         -- multi-cargo
permissions         (id, chave, modulo, descricao)             -- catálogo
role_permissions    (role_id, permission_id)                   -- editável pelo Admin

clients             (id, nome, empresa, contatos, pm_id, ativo)
client_users        (id, client_id, nome, email)               -- acessos ao portal
client_integrations (id, client_id, plataforma, credenciais_cifradas, status)

tasks               (id, titulo, descricao,                    -- What
                     objetivo,                                 -- Why
                     assignee_id, criado_por,                  -- Who
                     client_id, area, plataforma,              -- Where
                     prazo, recorrencia_regra,                 -- When
                     briefing,                                 -- How
                     verba,                                    -- How much
                     status, requer_aprovacao_cliente,
                     parent_task_id,                           -- subtarefas (D1)
                     recurrence_template_id)                   -- instância de recorrente
task_links          (id, task_id, url, titulo)                 -- links (Google Drive etc.)
task_activity       (id, task_id, user_id, acao, payload, timestamp)   -- trilha (D13)

sos_requests        (id, task_id, operador_id, head_id, tema, descricao, status, timestamps)
quality_audits      (id, task_id, head_id, avaliacao, observacoes)

deliverables        (id, client_id, task_id?, titulo_cliente, descricao, status)
deliverable_links   (id, deliverable_id, url, titulo)          -- links do Google Drive
approval_log        (id, deliverable_id, decisao, comentario, decidido_por, timestamp)
                    -- APPEND-ONLY: trigger bloqueia UPDATE/DELETE

metric_snapshots    (id, client_id, plataforma, periodo, payload_jsonb, coletado_em)
notifications       (id, destinatario, tipo, referencia, lida, criado_em)
```

---

## 5. Roadmap de desenvolvimento

Fases sequenciais; cada uma termina com algo usável. Estimativas em semanas de desenvolvimento efetivo, a calibrar com o time.

### Fase 0 — Fundação ✅ CONCLUÍDA
- ✅ Setup do repo: Next.js 16 + TS + Tailwind + Drizzle + Postgres.
- ✅ Autenticação interna (Better Auth): convite → aceite → login, sessão.
- ✅ Cargos e permissões orientados a dados (24 permissões, 17 cargos semeados;
  UI do Admin para editar permissões por cargo e atribuir cargos por usuário).
- ✅ Promoção automática a admin por cargo (CEO/COO — decisão D8).
- ✅ Cadastro de clientes (dados mínimos, PM responsável).
- ✅ Verificado ponta a ponta (smoke tests Playwright: login, convite, aceite,
  promoção a admin, criação de cliente, não-reuso de convite).
- **Entrega: Admin cadastra colaboradores com cargos e clientes.** ✓

### Fase 1 — Núcleo: gestão de tarefas ⭐ ✅ CONCLUÍDA
*É aqui que o produto vive ou morre — maior fatia de cuidado com UX.*
- ✅ CRUD de tarefa 5W2H completo, com links de mídia (Google Drive) e subtarefas (1 nível).
- ✅ Máquina de estados de status (D2) com transições validadas no servidor.
- ✅ Dashboard universal **"Minhas Tarefas"** agrupado por status.
- ✅ Eixo Cliente/Projeto (`/clientes/[id]`, agrupado por área) e eixo Área/Fila (`/filas`).
- ✅ Motor de recorrência no campo When (diária/semanal/quinzenal/mensal),
  com backfill de instâncias atrasadas (D6) — via `npm run tasks:recurrence`
  ou gatilho manual do admin.
- ✅ Trilha de atividade por tarefa (criou/editou/mudou status/links).
- ✅ Verificado ponta a ponta (Playwright: criar, mudar status, subtarefa,
  link, editar; recorrência testada com backfill e idempotência).
- **Entrega: Operações abandona ClickUp/Trello no dia a dia.** ✓

### Fase 2 — Hierarquia e visibilidade ✅ CONCLUÍDA
- ✅ Camada de escopo por cargo (§3.3): áreas visíveis (operador/Head) e
  clientes visíveis (PM vê os seus; admin/COO/CS veem tudo), aplicada a
  `/filas`, `/filas/[area]`, `/clientes` e `/clientes/[id]`.
- ✅ Sistema Head (`/head`): fila de SOS das áreas do Head (resolver),
  auditoria por amostragem (nota bom/regular/ruim + observações) e
  indicadores de treinamento (ranking de SOS por tema e por operador).
- ✅ SOS acionável dentro da tarefa, roteado ao Head da área, registrado na
  trilha de atividade.
- ✅ Nav e páginas escondem o que o cargo não pode ver (Clientes, Painel do Head).
- ✅ Verificado ponta a ponta (Playwright: escopo do designer, SOS→resolução,
  auditoria e treinamento do Head).
- Nota: a visão gerencial agregada (semáforo, anti-microgerenciamento acima
  do PM) é entregue na Fase 3 (dashboards).
- **Entrega: cada cargo vê exatamente o que a tabela do PRD define.** ✓

### Fase 3 — Dashboards gerenciais ✅ CONCLUÍDA
- ✅ Semáforo verde/amarelo/vermelho por cliente (regra D9 aprovada): vermelho
  = atraso ≥ 3 dias ou aprovação parada > 5 dias; amarelo = atraso < 3 dias;
  verde = sem atrasos.
- ✅ Dashboard `/gestao` (CEO/COO/admin): tiles de resumo da carteira +
  lista de clientes com semáforo, ordenada por severidade, com drill-down
  deliberado ao projeto (anti-microgerenciamento).
- ✅ C-levels setoriais (só `gestao.ver_setor`): placeholder — sem carteira
  operacional no MVP. Nav e acesso escopados por permissão.
- ✅ Verificado (semáforo reflete atrasos; designer sem gestão é bloqueado).
- **Entrega: gestão acompanha resultado sem microgerenciar.** ✓

### Fase 4 — Modo Cliente ✅ CONCLUÍDA
- ✅ Portal isolado (`/portal/*`) com auth própria por magic link (sem senha),
  sessão de cliente separada e proxy segregando os dois mundos.
- ✅ Entregável como entidade própria (D3/D4): título/descrição voltados ao
  cliente + links do Google Drive; o cliente nunca vê o 5W2H interno.
- ✅ Fluxo §4.1: criar rascunho → enviar (tarefa vai a "em aprovação" +
  notifica contatos) → cliente aprova/reprova com comentário → **log imutável**
  → tarefa volta a aprovada/reprovada, com rastro para o CS.
- ✅ Log de decisões IMUTÁVEL garantido por trigger no Postgres (UPDATE/DELETE
  bloqueados — verificado; nem via SQL direto).
- ✅ Histórico de decisões (leitura) e stub de dashboard de performance
  (ganha vida na Fase 5).
- ✅ Gestão de contatos do portal na página do cliente (adicionar + enviar acesso).
- ✅ Verificado ponta a ponta (Playwright + SQL): 14 asserções, incluindo
  imutabilidade do log e isolamento portal↔interno.
- **Entrega: cliente aprova pelo portal, com registro auditável.** ✓

### Fase 5 — Integrações de performance ✅ CONCLUÍDA
- ✅ Conectores read-only Meta Ads e Google Ads (chamadas reais: insights/GAQL),
  com abstração de provider e um provider de exemplo (`ADS_MODE=sample|live`).
- ✅ Credenciais por cliente CIFRADAS (AES-256-GCM); app nunca escreve nas
  plataformas (§8).
- ✅ Sync periódico (`npm run ads:sync` + gatilho) → `metric_snapshots`
  (cache com timestamp).
- ✅ Dashboards de campanha (KPIs: investimento, impressões, cliques, CTR,
  CPL/CPA, conversões, ROAS; por período e por campanha) — interno
  (PM/gestor de tráfego) e portal do cliente.
- ✅ Resiliência §9 verificada: se a API falhar, mantém o último snapshot e
  marca status "erro" com mensagem clara — o dashboard nunca quebra.
- ✅ D12 resolvido: APIs Meta/Google já aprovadas pela Oxford. Para ativar os
  dados reais: `ADS_MODE=live` + credenciais no `.env` + tokens por cliente na UI.
- **Entrega: dashboards de performance com dados reais das plataformas.** ✓

### Fase 6 — Polimento e go-live (1–2 semanas)
- Notificações in-app + e-mail consolidadas.
- Testes E2E dos fluxos críticos (aprovação, permissões, recorrência).
- Ajustes de UX com usuários reais (piloto com 1 PM + 2 operadores + 1 cliente beta).
- **Entrega: MVP em produção.**

**Total estimado: ~12–16 semanas** de desenvolvimento efetivo (1 dev full-time; comprime com mais gente, com paralelismo real a partir da Fase 2).

---

## 6. Riscos principais

| Risco | Mitigação |
|---|---|
| Aprovação da Meta Marketing API demorar | Iniciar processo já (D12); fallback de upload manual de métricas |
| Núcleo de tarefas com UX inferior ao ClickUp → time não adota | Fase 1 ganha o maior investimento; piloto com usuários reais antes de avançar |
| Permissões viram complexidade infinita | Catálogo fechado de permissões por módulo no MVP; Admin edita atribuições, não cria permissões novas |
| Escopo crescer para o "fora de escopo" (§1.2) | PRD é o contrato; qualquer item novo entra num backlog v2, não no MVP |
