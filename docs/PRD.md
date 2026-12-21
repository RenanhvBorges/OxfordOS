# PRD — OxfordOS
### Sistema de Gestão Interna e Portal de Clientes da Oxford Soluções Digitais

**Versão:** 2.0 (em andamento — ver §13)
**Status:** Em produção na Oxford; evoluindo para plataforma SaaS multi-agência
**Última atualização:** Dezembro de 2026

---

## 1. Visão geral

**O núcleo do MVP do OxfordOS é uma ferramenta de gestão de tarefas, processos e projetos para o setor de Operações da Oxford — o substituto direto de Monday, Trello, ClickUp e similares.** Todo o resto (modo cliente, hierarquia de perfis, permissões) existe para servir esse núcleo: dar ao time de Operações um lugar único, organizado por cargo e por cliente, para controlar o que precisa ser feito, por quem, e com que status — sem depender de ferramentas externas fragmentadas.

O **Modo Cliente** é uma extensão desse núcleo (não o produto principal): um portal simples e isolado onde o cliente acompanha performance e aprova entregáveis que nascem do trabalho organizado dentro do Modo Interno.

Em outras palavras: se o OxfordOS falhar em ser um bom quadro de tarefas/projetos para quem opera no dia a dia, o resto do produto perde sentido. Esse deve ser o critério de priorização de qualquer decisão de escopo do MVP.

O sistema tem dois ambientes completamente separados:

- **Modo Interno (núcleo do MVP)** — usado por todos os colaboradores da Oxford para gerenciar tarefas, processos e projetos: criação e atribuição de tarefas, fluxo de status, hierarquia de visibilidade por cargo, auditoria, dashboards de performance de cliente.
- **Modo Cliente (extensão)** — portal simplificado, usado pelos clientes da Oxford exclusivamente para acompanhar performance e aprovar entregáveis.

### 1.1 Problema a resolver

- O setor de Operações da Oxford hoje depende de múltiplas ferramentas não integradas (ClickUp, Monday, Trello, Slack) para organizar tarefas, processos e projetos, gerando dispersão de informação e retrabalho.
- Falta de clareza sobre quem pode ver o quê, gerando tanto excesso de exposição quanto microgerenciamento.
- Ausência de um registro formal e auditável de aprovações de clientes.
- Cadastro de colaboradores e clientes hoje é manual e não padronizado.

### 1.2 O que o MVP precisa fazer bem, antes de qualquer outra coisa

1. Criar, atribuir, organizar e acompanhar tarefas (método 5W2H) — equivalente funcional a um "board" de Monday/Trello/ClickUp.
2. Organizar tarefas por dois eixos simultâneos: **projeto/cliente** e **área/fila de trabalho**.
3. Refletir a hierarquia real da Oxford na visibilidade de cada usuário sobre essas tarefas (sem microgerenciamento de cima para baixo).
4. Dar a cada colaborador um dashboard pessoal de "minhas tarefas", sempre.

Tudo isso descrito neste documento (permissões, modo cliente, auditoria) é construído em cima dessa base operacional — não ao lado dela.

### 1.2 Fora de escopo do MVP

Estes itens são reconhecidos como necessários no futuro, mas **não fazem parte da primeira versão**:

- Módulo financeiro (contratos, faturamento, comissionamento).
- Módulo comercial dentro do app (pipeline continua no Active Campaign).
- Chat entre a Oxford e o cliente dentro do app (a conversa com o cliente permanece no WhatsApp/e-mail). O chat interno por cliente (seção 5.5) é apenas do time Oxford.
- Ações nas plataformas de anúncio pelas telas do app (elas são somente leitura). A única exceção são os **agentes de IA** (seção 12), que executam apenas as ações e limites configurados pelo PM.
- Criação direta de tarefas pelo cliente: o cliente abre **chamados** (seção 4), nunca tarefas. Um colaborador da Oxford avalia o chamado e, se necessário, cria a tarefa manualmente.

---

## 2. Princípios de design (não negociáveis)

Estes princípios devem guiar toda decisão de produto e interface daqui em diante:

1. **Acompanhar resultado não é microgerenciar processo.** Dados de performance de cliente (campanhas, métricas) são visíveis a múltiplos níveis hierárquicos. Dados de execução interna (quem fez o quê, quando, com que dificuldade) são restritos ao par PM ↔ operador.
2. **Cargos acima do Gerente de Projetos (PM) não podem microgerenciar o PM ou seus subordinados.** Visão gerencial é sempre agregada (verde/amarelo/vermelho), nunca no nível de subtarefa, a menos que o usuário faça drill-down deliberado.
3. **Todo colaborador é, antes de tudo, um executor de tarefas.** Independente do cargo, todos possuem um dashboard universal de "minhas tarefas".
4. **O app é fonte da verdade para tarefas, aprovações e histórico. É apenas espelho (read-only) para dados de performance externos.** Exceção: os agentes de IA (seção 12) podem executar ações nas plataformas de anúncio, dentro do que o PM configurou, e tudo fica registrado.
5. **Simplicidade acima de configurabilidade.** Sempre que uma solução "simples e direta" resolver, ela é preferível a um sistema de configuração genérico (ex: 5W2H em vez de "templates de rotina").

---

## 3. Perfis e hierarquia organizacional

### 3.1 Estrutura de cargos

```
C-LEVEL
├── CEO (Diretor Executivo)
├── COO (Diretor de Operações)
├── CFO (Diretor Financeiro)
├── CMO (Diretor de Marketing — marketing da própria Oxford)
└── CSO (Diretor de Vendas)

HEADS (supervisores técnicos de área — não gerenciam pessoas)
├── Head de Tráfego
├── Head de Design
├── Head de IA
└── Head de Programação

LIDERANÇA INTERMEDIÁRIA
└── Gerente de Projetos (PM) — reporta ao COO; lidera entregas cross-área

OPERADORES
├── Gestor de Tráfego
├── Designer
├── Editor
└── Programador

COMERCIAL (fora do fluxo operacional do app; MVP não inclui módulo próprio)
├── Closer
├── SDR
└── CS (Customer Success — ponte de notificação com o cliente)
```

### 3.2 Regras de atribuição de cargos

- Um colaborador pode acumular **múltiplos cargos** (ex: hoje, uma pessoa acumula PM + CS).
- O **Admin** do sistema atribui e revoga cargos por colaborador a qualquer momento.
- Cada cargo carrega um conjunto de permissões predefinidas; o Admin pode ajustar essas permissões por cargo (sistema de permissões por módulo).

### 3.3 O que cada papel enxerga

| Papel | Visão de tarefas/processo | Visão de performance de cliente | Escopo |
|---|---|---|---|
| **CEO / Donos** | Dashboard gerencial agregado, todas as abas por macro-setor (Comercial, Marketing, Operações, etc.) | Total | Toda a empresa |
| **COO** | Mesmo nível de detalhe que o PM (mas agregado a toda a carteira) | Total, mesmo nível dos PMs | Operações |
| **CFO / CMO / CSO** | Dashboard gerencial do próprio macro-setor apenas | Não aplicável (fora do eixo operação-cliente) | Próprio setor interno da Oxford |
| **Head de área** | Fila de auditorias sob demanda, chamados de SOS, indicadores de treinamento da própria área | Não | Própria área técnica (qualidade, não prazo) |
| **Gerente de Projetos (PM)** | Detalhe completo de tarefas dos seus clientes/projetos | Dashboards de campanhas de tráfego + ferramentas de cliente (quando disponíveis) | Seus clientes/projetos |
| **Gestor de Tráfego** | Própria fila de tarefas | Dashboards de campanhas dos seus clientes | Suas contas |
| **Designer / Editor / Programador** | Própria fila de tarefas + indicador de produção da área (volume, prazo cumprido) | Não | Suas tarefas |
| **CS** | Status de aprovações pendentes por cliente (sem conteúdo interno de produção) | Não | Relacionamento pós-venda |
| **Closer / SDR** | Fora do app no MVP (pipeline no Active Campaign) | — | — |
| **Todos os colaboradores** | Dashboard universal "Minhas Tarefas" | — | Individual |

---

## 4. Modo Cliente

Ambiente completamente isolado do modo interno, com as seguintes funcionalidades:

1. **Dashboard de performance** — dados de campanhas e ferramentas, consumidos via API em modo somente leitura. Inclui dados de vendas de algumas plataformas e, para clientes com rastreamento offline e/ou API de conversões, os valores atribuídos a cada campanha.
2. **Fila de aprovações pendentes** — criativos, campanhas e ações aguardando decisão do cliente.
3. **Histórico/log de decisões** — registro imutável de tudo que já foi aprovado ou reprovado, com timestamp, item e decisão.
4. **Chamados** — o cliente abre chamados para a equipe Oxford (assunto, tipo e descrição) e acompanha a conversa. Cada chamado cai para o PM do cliente, com prazo de 24 horas úteis para resposta e avisos de prazo. Chamado não é tarefa: o PM o avalia e, se necessário, cria a tarefa manualmente (ver 5.2).

### 4.1 Fluxo de aprovação

```
Operador finaliza entregável
        ↓
Item entra em "pronto para aprovação"
        ↓
App notifica o cliente automaticamente
        ↓
Cliente aprova ou reprova no app (com comentário opcional)
        ↓
Decisão é gravada em log imutável (não editável, não deletável)
        ↓
CS é notificado do resultado (apenas para acompanhamento, sem ação obrigatória)
        ↓
Se aprovado → operador publica manualmente na plataforma (fora do app)
Se reprovado → volta para o operador/PM
```

**Importante:** a publicação após aprovação é sempre manual, feita por um colaborador. Os agentes de IA (seção 12) não publicam entregáveis aprovados pelo cliente.

### 4.2 O que o Modo Cliente explicitamente NÃO tem

- Chat com o time (a conversa em tempo real permanece no WhatsApp/e-mail, em horário de suporte definido). O chat por cliente existe só no Modo Interno (5.5).
- Criação de tarefas (o cliente só abre chamados).
- Qualquer contato com agentes de IA: agentes (seção 12) não existem para o cliente.
- Qualquer visão de processo interno (tarefas, prazos internos, quem está fazendo o quê).

---

## 5. Modo Interno — Gestão de tarefas

### 5.1 Cadastro de tarefa (método 5W2H)

Toda tarefa é criada com os seguintes campos:

| Campo | Descrição |
|---|---|
| **What (o quê)** | Título e descrição da tarefa |
| **Why (por quê)** | Objetivo/motivo (ex: manutenção de rotina, melhoria de resultado) |
| **Who (quem)** | Responsável pela execução; quem criou fica registrado automaticamente |
| **Where (onde)** | Cliente/projeto/plataforma relacionados |
| **When (quando)** | Prazo — único campo com opção de recorrência (uma vez / diária / semanal / mensal, etc.) |
| **How (como)** | Instruções e briefing de execução |
| **How much (quanto)** | Verba/custo envolvido, se aplicável (campo opcional; financeiro pleno fica fora do MVP) |

### 5.2 Origem das tarefas

Tarefas podem nascer de duas formas:

1. **Criação manual** — por qualquer colaborador com autonomia para tal (a iniciativa é *obrigação* do PM; para os demais cargos, iniciativa é bem-vinda mas não obrigatória).
2. **Recorrência automática** — configurada no próprio campo "When" no momento da criação (ex: relatório toda sexta-feira).

> Nota: solicitações de clientes **não** viram tarefa automaticamente. O cliente pode abrir um **chamado** no portal (seção 4) ou falar via WhatsApp/e-mail; em qualquer caso, um colaborador (tipicamente o PM ou CS) avalia e, se necessário, cria a tarefa manualmente no app.

Há uma terceira origem (planejada): tarefas **atribuídas a agentes de IA** (seção 12), criadas e atribuídas pelo PM.

### 5.3 Eixos de organização das tarefas

- **Eixo Projeto/Cliente** — visão do PM: tudo que está sendo entregue para um cliente específico, cruzando áreas.
- **Eixo Área/Fila de trabalho** — visão do operador: minhas tarefas, independente do cliente.

### 5.4 Sistema de auditoria e suporte técnico (Head)

O Head não é aprovador obrigatório na cadeia de produção. Seu papel no app:

- **SOS / pedido de ajuda técnica** — o operador pode acionar o Head diretamente dentro de uma tarefa quando trava; fica registrado.
- **Auditoria por amostragem** — o Head escolhe entregas para revisar qualidade, não todas.
- **Trilha de treinamento** — indicadores de quais operadores mais acionam SOS, em quais temas, alimentando capacitação futura.

### 5.5 Chat interno por cliente

- Cada cliente tem um chat próprio, com a **equipe Oxford** daquele cliente (PM, gestores e demais envolvidos).
- O cliente **não** participa desse chat nem o enxerga. É estritamente do Modo Interno.
- Visibilidade segue o escopo por cliente já existente (quem não está na equipe do cliente não vê o chat).
- Atualização a cada poucos segundos (sem tempo real de verdade, por causa da hospedagem serverless), contador de não lidas e mensagens apagáveis pelo autor (ou por um administrador).
- Cliente inativo: chat somente leitura.
- Agentes de IA (seção 12) podem ser chamados neste chat por qualquer colaborador que tenha acesso a ele.

---

## 6. Cadastro e onboarding

### 6.1 Colaboradores

- Admin cadastra e-mail do colaborador.
- Admin atribui um ou mais cargos.
- Colaborador recebe convite por e-mail para ativar acesso.
- Admin pode reatribuir/revogar cargos a qualquer momento.

### 6.2 Clientes

- Cadastro simples, disparado no momento em que um lead vira cliente (fora do MVP: integração automática com Active Campaign; no MVP, cadastro manual pelo PM/Admin).
- Dados mínimos: nome do cliente/empresa, contatos, PM responsável, credenciais/config de API das plataformas (para leitura de dados).

---

## 7. Sistema de permissões

- Permissões são organizadas **por módulo** (ex: ver tarefas de tráfego, aprovar criativo internamente, ver dashboard financeiro do cliente, criar tarefa para outro cargo).
- Cada cargo vem com um conjunto padrão de permissões, mas o **Admin pode customizar** essas permissões por cargo.
- Um colaborador com múltiplos cargos acumula a união das permissões de todos os cargos atribuídos.

---

## 8. Integrações

| Integração | Tipo | Finalidade |
|---|---|---|
| Meta Ads / Google Ads / outras plataformas de anúncio | API de leitura; escrita só pelos agentes de IA *(planejado)* | Alimentar dashboards de performance (interno e cliente). Agentes executam as ações permitidas (seção 12) |
| Shopify | API somente leitura (`read_orders`) | Vendas da loja e cruzamento com campanhas por UTM |
| Ferramentas próprias do cliente (quando disponíveis) | API somente leitura | Complementar dashboard do cliente |
| Active Campaign | Fora do MVP | Pipeline comercial; integração futura na virada lead → cliente |
| Provedores de IA (OpenAI, Anthropic etc.) | API de chamada de modelos *(planejado)* | Executar os agentes de IA (seção 12). Chave cadastrada pelo próprio usuário na UI e armazenada cifrada |

As telas do app **nunca** escrevem nas plataformas de anúncio — são consumidoras de dados para exibição. A única via de escrita são os **agentes de IA** (seção 12): somente as ações marcadas como permitidas no agente, dentro dos limites configurados, com registro imutável de cada ação.

---

## 9. Requisitos não-funcionais (a validar com o time técnico)

- Registro de log de aprovação deve ser **imutável** (auditável, sem edição/exclusão possível).
- Separação técnica clara entre Modo Cliente e Modo Interno (idealmente domínios/rotas distintos, com controle de acesso rígido).
- Dashboards de performance devem lidar com falha/latência de API externa sem quebrar a experiência (cache, estados de erro claros).
- Sistema de permissões deve ser orientado a dados (tabela cargo → permissões, não hardcoded), para permitir customização pelo Admin sem deploy de código.
- Chaves de API dos provedores de IA devem ser armazenadas cifradas, nunca expostas ao navegador nem aos logs.
- Dados enviados a provedores de IA: somente campanhas e performance, além das instruções da tarefa ou da mensagem que acionou o agente. Sempre dentro do escopo de clientes do PM dono do agente.
- Toda ação de um agente nas plataformas de anúncio deve ser gravada em log **imutável**, com valor anterior e novo, permitindo auditoria e reversão.

---

## 10. Glossário

- **PM** — Gerente de Projetos. Lidera entregas cruzando áreas, reporta ao COO, responsável pela iniciativa de criação de tarefas.
- **Head** — Supervisor técnico de uma área (Tráfego, Design, IA, Programação). Não gerencia pessoas; audita, treina, dá suporte técnico sob demanda.
- **CS** — Customer Success. Ponte de relacionamento pós-venda; notifica e acompanha, não intermedeia aprovações.
- **SOS** — Pedido de ajuda técnica de um operador a um Head, registrado dentro de uma tarefa.
- **5W2H** — Método de estruturação de tarefa: What, Why, Who, Where, When, How, How much.
- **Agente de IA** — assistente pessoal de um PM, configurado dentro do app (prompt, personalidade, provedor, modelo, ações permitidas e limites). Executa tarefas atribuídas pelo PM, age nas plataformas de anúncio dentro do permitido e pode ser chamado no chat interno do cliente. Nunca interage com o cliente.
- **Chamado** — solicitação aberta pelo cliente no portal. Não é tarefa; um colaborador decide se vira tarefa.
- **Modo Cliente / Modo Interno** — Os dois ambientes isolados do OxfordOS.

---

---

## 11. Próximos passos sugeridos

1. Detalhar wireframes/telas por perfil (começando pelo dashboard universal "Minhas Tarefas").
2. Especificar o modelo de dados (entidades: Usuário, Cargo, Permissão, Cliente, Tarefa, Aprovação/Log, Integração de API).
3. Definir stack técnica e arquitetura (a validar com o time de programação da Oxford).
4. Priorizar backlog do MVP em sprints.

---

## 12. Agentes de IA *(planejado)*

Os agentes são um recurso do **Modo Interno**. Cada agente é **pessoal de um Gerente de Projetos (PM)**: só o dono cria, edita e configura. **Nenhum agente interage com o cliente** (nem no portal, nem em canal algum).

### 12.1 Configuração pela interface

Tudo é feito pela UI, sem código nem variáveis de ambiente:

- **Provedor de IA** — o próprio usuário cadastra a chave de API do provedor (OpenAI, Anthropic etc.). A chave é armazenada cifrada.
- **Agente** — nome, prompt/instruções, personalidade, provedor e modelo.
- **Ações permitidas** — na criação/edição, o PM marca quais ações o agente pode executar nas plataformas de anúncio (ex: pausar/ativar campanha, ajustar orçamento). O agente não executa nada fora dessa lista.
- **Limites** — configurados pelo PM na criação/edição: limite de uso (custo ou execuções; sem limite por padrão) e travas das ações (ex: variação máxima de orçamento).
- Quem pode criar agentes é controlado pelo sistema de permissões (seção 7).

### 12.2 Uso

- **Tarefas** — o PM atribui tarefas rotineiras (inclusive recorrentes) a um agente seu, no mesmo modelo 5W2H das demais tarefas.
- **Chat** — no chat interno de um cliente (5.5), **qualquer colaborador** com acesso àquele chat pode chamar um agente. A resposta fica visível para a equipe Oxford, nunca para o cliente. Quando quem chama **não é o PM dono**, o agente **só analisa e responde**, sem executar nenhuma ação nas plataformas. Quando é o **PM dono**, o agente pode executar as ações permitidas.
- **Chat privado com os agentes** — cada PM tem um chat só seu com os próprios agentes, separado do chat da equipe, com seletor de agente e histórico por agente. Nele o agente pode executar as ações permitidas (quando existirem). Ninguém além do PM dono vê essa conversa.
- **@agente na equipe** — em cada chat de cliente, um dropdown lista os agentes ativos dos donos que têm acesso àquele cliente (e com "disponível nos chats da equipe" ligado). A resposta é gerada em segundo plano, com indicador "digitando…", e entra no chat com o selo do agente. Limites: cota diária própria para chamadas de colegas (padrão 30 por agente, configurável, sem consumir o limite do dono) e 20 chamadas por pessoa por hora, conferidos de forma atômica. O log do agente registra quem chamou. O histórico do chat é tratado como conteúdo não confiável pelo modelo.
- **Ajustes** — é possível pedir ajuste na entrega do agente; o pedido e a nova versão ficam registrados.
- **Tarefas agendadas** — o PM agenda execuções recorrentes (a cada hora, diária, dias úteis, semanal, mensal, cron avançado) ou únicas, com fuso horário, no estilo das tarefas agendadas do Claude. A cada disparo o agente recebe a instrução salva. O resultado vai sempre para o log do agente e, por escolha do PM, para uma notificação e/ou para o chat interno de um cliente (só equipe Oxford). Intervalo mínimo de 1 hora. Cada agendamento terá um interruptor "permitir ações nas plataformas" (desligado por padrão), que só vale se o agente tiver ações habilitadas e o interruptor `AGENTS_ACTIONS_ENABLED` estiver ligado.

### 12.3 Ações nas plataformas de anúncio

- Os agentes agem nas plataformas (Meta Ads e Google Ads) usando as mesmas credenciais que a Oxford já usa.
- Só executam as ações permitidas no agente e dentro dos limites configurados.
- O catálogo inclui ações **irreversíveis** (ex: excluir campanha). O PM pode habilitá-las; a interface as sinaliza como tal. Ações irreversíveis ficam no log, mas não podem ser desfeitas.
- **Fora dos agentes:** upload de públicos (listas de pessoas) e conversões offline continuam sendo feitos pela equipe via MCP local, fora do OxfordOS.
- Cada ação é gravada em log imutável com: agente, quem acionou (tarefa ou colaborador no chat), cliente, conta, objeto alterado, valor anterior, valor novo, horário e resultado. Isso permite auditar e reverter.

**Implementado (v1):** pausar, ativar e alterar orçamento diário (campanha/conjunto/anúncio no Meta; campanha/grupo/anúncio no Google, orçamento só de campanha e nunca compartilhado). Travas no código: ação habilitada no agente, simulação (padrão ligada), máx. ações por execução (5) e por dia (20), variação máx. de orçamento (20%) e uma mudança de orçamento por objeto a cada 24h. Só dono em chat privado ou agendamento autorizado; colegas no chat da equipe e tarefas nunca executam ações. Cada resultado é conferido com nova leitura. Desfazer: só pelo dono na interface, e só se o valor atual ainda for o que a ação deixou. Ações irreversíveis, lances, datas e criação ficam fora da v1.

### 12.4 Isolamento das funções atuais

Os agentes **não podem atrapalhar** o que já funciona com as plataformas (dashboards, sincronização, vendas):

- Código separado: módulo próprio dos agentes e das ações de escrita. As funções atuais de leitura e sincronização não são alteradas; os agentes só reaproveitam a leitura das credenciais.
- Falha isolada: erro, lentidão ou chave inválida de um agente/provedor de IA nunca derruba telas, sincronizações ou chamados.
- Cota das APIs: as plataformas limitam chamadas por conta/token. As chamadas dos agentes devem ser contidas (limites por execução e intervalo entre chamadas) para não esgotar a cota usada pelos dashboards.
- Conexões existentes intocadas: nenhuma mudança na conexão atual da Meta ou do Google.
- Desligamento geral: um interruptor desativa todos os agentes sem afetar o resto do sistema.

### 12.5 Dados e escopo

- O agente só atua nos clientes que o PM dono pode ver.
- Ao provedor de IA vão somente dados de campanhas e performance, além das instruções da tarefa ou da mensagem que acionou o agente.

### 12.5.1 Identidade visual

- Cada agente tem **cor** (paleta curada, com contraste de texto adequado) e **avatar SVG** gerado de forma determinística por uma semente salva (sorteável pelo PM).
- Tudo que vem de um agente é identificado por um **selo fixo "Agente"** na cor dele (chat do cliente, notificações, log). O selo vale só para conteúdo gravado pelo sistema em nome do agente, nunca para texto digitado por pessoas.
- Respostas de agentes são exibidas com **markdown seguro**: sem imagens, sem HTML cru, sem links `javascript:`.

### 12.6 Log por agente

Cada agente tem um log auditável com: o que executou, quando, quem acionou, a tarefa ou conversa relacionada, entrada/saída, ações nas plataformas e resultado, incluindo falhas. O log não é editável.

### 12.7 Fora do escopo inicial

- Modos de produção (planejamento, aprovação por ação, automático), adiados pela complexidade inicial.

### 12.9 Etapas e decisões (ordem de entrega)

1. **Chat privado e @agente** (sem ferramentas). *Entregue.*
2. **Documentos, memória, diretrizes e ferramentas por agente.** Cada agente é **vinculado explicitamente aos clientes** em que atua. Documentos (markdown, JSON, CSV) são **por cliente**, com histórico de versões e proteção contra edição concorrente. Cada agente tem uma **memória** própria, carregada a cada execução. As **diretrizes estratégicas** do cliente (o que é CPA bom ou ruim, metas, quando descartar um criativo) são um documento por cliente que **pode ir ao provedor de IA como contexto**: os agentes ajudam o PM a redigi-las gravando **rascunhos**, e **só o PM publica**; os demais agentes leem apenas a versão publicada. As ferramentas de cada agente são escolhidas no formulário.
3. **Leitura de dados de campanhas** (a série diária por campanha já existe e é reaproveitada).
4. **Ações de escrita** com log imutável (antes e depois) e desfazer, mais o **agente supervisor** (lê execuções, ações e documentos dos outros, grava relatório e notifica o PM, sem alterar nenhum agente).

Os agentes **não conversam entre si**: colaboram por documentos (o analista grava, o otimizador lê, o supervisor revisa) e pela ordem dos horários dos agendamentos.

### 12.8 A definir

- Lista final de ações disponíveis: catálogo de Meta e Google mapeado em `docs/AGENTES-ENDPOINTS.md`, a confirmar na documentação oficial na implementação.
- Valores padrão das travas de ação ao criar um agente.

---

## 13. Plataforma SaaS / multi-tenant *(em andamento)*

O OxfordOS passa a atender várias agências (organizações) na mesma instalação. A Oxford é a primeira organização e **não pode parar** durante a transição. Diagnóstico, decisões (ADRs) e plano por fases: `docs/escala/`.

**Princípios**
- Banco único; cada dado pertence a uma organização (`organization_id`) com isolamento em duas camadas: aplicação e RLS do Postgres (falha fechada).
- Estrutura (cargos, áreas, expediente) e marca configuráveis por organização, a partir de modelos ("Modelo Oxford" e "Agência enxuta").
- Integrações (Meta, Google, Shopify) conectadas por organização; a Oxford mantém o modo atual até migrar.
- Autoatendimento com trial; plano atribuído no console da plataforma (sem gateway de pagamento).
- Dados no Brasil sempre que o fornecedor permitir (Vercel `gru1`, Neon São Paulo).

**Fases**
| Fase | Tema | Estado |
|---|---|---|
| 0 | Diagnóstico e plano | concluída |
| 1 | Rede de segurança: testes, CI de PR, monitoramento de erros sem dados pessoais, migração só em produção | em revisão |
| 2 | Multi-tenancy de dados (organização + RLS) | em andamento (2a–2b6 em revisão) |
| 3 | Estrutura e marca configuráveis | planejada |
| 4 | Jobs e filas por organização | planejada |
| 5 | Integrações por organização | planejada |
| 6 | Autoatendimento | planejada |
| 7 | Endurecimento e escala | planejada |

**Fora do escopo**: gateway de pagamento, chat em tempo real, domínio próprio/white-label completo, novas integrações, app mobile.
