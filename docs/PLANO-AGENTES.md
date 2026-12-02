# Plano de implementação — Agentes de IA

Especificação: PRD §12 e `docs/AGENTES-ENDPOINTS.md`. Este plano diz **como** e **em que ordem**.
Status: **fase 1 implementada e em produção**; **agendamentos e dropdown de modelos implementados** (migração 0018); ferramentas (fases 2 e 3) e chats (fase 4) pendentes.

## Decisões de arquitetura

1. **Loop do agente hospedado no OxfordOS** (Messages API + ferramentas), não em serviço gerenciado
   de terceiros. Motivo: o agente precisa de vários provedores (OpenAI, Anthropic...) e as
   ferramentas usam banco e credenciais da Oxford, que não devem sair do servidor.
2. **SDKs oficiais por provedor** atrás de uma interface única nossa (`LlmProvider`):
   `@anthropic-ai/sdk` (v1.16.0 no npm hoje) e `openai` (v7.66.0). Cada adaptador traduz
   mensagens e chamadas de ferramenta. Começa com Anthropic e OpenAI; outros entram como
   novos adaptadores. *API exata de cada SDK conferida na documentação na hora de codar.*
3. **Módulo isolado:** `src/lib/agents/` (serviços, provedores, executor) e, na fase 3,
   `src/lib/ads/actions/` (escrita). Nada em `lib/ads/meta.ts`, `google.ts` ou `shopify/` muda
   (PRD §12.4).
4. **Chaves de API** cifradas com `lib/crypto.ts` (mesmo padrão das credenciais atuais);
   nunca voltam ao navegador, só os 4 últimos caracteres.
5. **Interruptor geral:** variável `AGENTS_ENABLED` (padrão desligado). Desligado = menu some,
   rotas e ações recusam. Liga em produção só depois de testado.

## Fases

| Fase | Entrega | Mexe em plataforma? |
|---|---|---|
| **1. Fundação** | Provedores, cadastro de agentes, "testar agente" (conversa sem ferramentas), log de execuções | Não |
| 2. Tarefas + leitura | Atribuir tarefa ao agente, executor (manual + cron), entrega e ajuste, ferramentas de leitura (métricas do cache) | Só leitura |
| 3. Ações | Escrita Meta/Google do catálogo, travas, log imutável com antes/depois, desfazer | Sim |
| 4. Chats | `@agente` no chat do cliente e chat privado PM × agentes | Conforme regras do §12.2 |

## Fase 1 — detalhe

### Banco (1 migração nova, `0017_agentes`)

| Tabela | Campos principais |
|---|---|
| `ai_providers` | `id`, `owner_id` (usuário), `provider` (`anthropic`/`openai`), `label`, `api_key_cipher`, `created_at`, `updated_at` |
| `ai_agents` | `id`, `owner_id` (PM), `name`, `instructions` (prompt), `personality`, `provider_id`, `model`, `allowed_actions` (text[], usado na fase 3), `limits` (jsonb: uso e travas), `is_active`, datas |
| `agent_runs` | `id`, `agent_id`, `triggered_by` (usuário), `origin` (`teste` agora; `tarefa`/`chat` depois), `status` (`executando`/`concluida`/`erro`), `input`, `output`, `tokens_in`, `tokens_out`, `error`, `started_at`, `finished_at` |
| `agent_test_messages` | histórico da conversa de teste (agente, autor, texto, data) |

Mais: permissão `agentes.gerenciar` inserida na própria migração (padrão da `0009`), concedida
por padrão ao cargo PM. Revisão pelo agente `revisor-migracoes` antes do commit.

### Código

- `src/lib/agents/providers/` — interface `LlmProvider` + adaptadores Anthropic e OpenAI
  (enviar mensagens, listar modelos para o seletor, testar a chave).
- `src/lib/agents/agent-service.ts` — CRUD com checagem de dono (só o PM dono vê/edita).
- `src/lib/agents/run-service.ts` — cria a execução, chama o provedor com timeout, grava
  resultado/erro/tokens. Erros ficam no log, nunca derrubam a página.
- Telas em `src/app/(interno)/agentes/`:
  - `/agentes` — lista dos meus agentes + botão "Novo agente".
  - `/agentes/provedores` — minhas chaves (adicionar, testar, remover).
  - `/agentes/novo` e `/agentes/[id]` — formulário (nome, instruções, personalidade, provedor,
    modelo, limites) + aba **Testar** (conversa) + aba **Log** (execuções).
- Item "Agentes" no menu, visível com a permissão e com `AGENTS_ENABLED`.

### Ordem dos commits

1. Schema + migração + permissão (revisão de migração).
2. Adaptadores de provedor + serviço de provedores + tela de chaves.
3. Serviço e telas de agentes.
4. Execução de teste + log.
5. Menu, interruptor, README/PRD. Verificação: lint, tipos, build e teste manual.

### Fora da fase 1

Ferramentas, tarefas, chats, ações nas plataformas.

## Pontos em aberto

- Plano da Vercel e limite de duração das funções (impacta fases 2+, não a 1).
- Valores padrão das travas (fase 3).

## Ajuste pós-fase 1 — modelos em lista e agendamentos

- **Modelos em dropdown:** a lista vem da API do provedor (`listModels`), só modelos de
  texto; lista de reserva com aviso se a API falhar.
- **Agendamentos:** tabela `agent_schedules` (cron de 5 campos + fuso, ou disparo único),
  executor em `src/lib/agents/schedule-runner.ts`, rota `/api/cron/agentes` (Bearer
  `CRON_SECRET`) chamada a cada 5 min pelo workflow `agentes-agendados.yml`. Reivindicação
  atômica do horário (sem execução dupla), entrega isolada (log, notificação, chat).
- **Decidido:** execuções agendadas só leitura/relatório por padrão; o interruptor
  "permitir ações" por agendamento existe no schema (`allow_actions`) mas fica desligado e
  inativo até as ferramentas de escrita existirem.
- **Identidade visual (migração 0019):** cor e avatar SVG por semente (`ai_agents.avatar_seed`,
  `color`), `chat_messages.agent_id` para o selo "Agente", markdown seguro
  (`react-markdown`, sem imagens/HTML), cards com estatísticas, prévia de execuções,
  modelos de agente prontos.
- **Etapa 1 (chat privado + @agente):** migração 0020 (`agent_chat_messages`,
  `ai_agents.team_chat`, `agent_runs.client_id`). `/agentes/chat`; dropdown de agente no chat
  da equipe; `after()` para responder em segundo plano; indicador digitando.
- **Etapa 2 (a fazer) — pré-requisito de segurança:** a regra "quem não é o dono só lê" deve ser
  **imposta no código** (filtrar as ferramentas por `callerIsOwner`: só leitura para não donos),
  não apenas no prompt. O histórico do chat já é enviado como dado não confiável.
- **Etapa 2 (a fazer):** documentos por cliente com versões, memória por agente, diretrizes
  (rascunho dos agentes, publicação só pelo PM), vínculo agente × cliente, seleção de
  ferramentas e o laço de ferramentas nos dois provedores (limite de passos e de tempo).
- **Etapa 3 (a fazer):** ferramentas de leitura de campanhas.
- **Etapa 4 (a fazer):** ações de escrita com log imutável + desfazer; agente supervisor;
  frequência com vários dias da semana no agendador.
- **Backlog visual:** chips de tom de voz, regenerar resposta no teste, calendário de execuções.
- **Próximo:** catálogo de ferramentas (leitura primeiro, depois escrita com log imutável).
