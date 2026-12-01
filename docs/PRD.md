# PRD — OxfordOS
### Sistema de Gestão Interna e Portal de Clientes da Oxford Soluções Digitais

**Versão:** 1.1
**Status:** Em definição — pronto para início de desenvolvimento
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
- Execução automática de ações nas plataformas de anúncio (o app é somente leitura de dados de performance).
- Criação direta de tarefas pelo cliente: o cliente abre **chamados** (seção 4), nunca tarefas. Um colaborador da Oxford avalia o chamado e, se necessário, cria a tarefa manualmente.

---

## 2. Princípios de design (não negociáveis)

Estes princípios devem guiar toda decisão de produto e interface daqui em diante:

1. **Acompanhar resultado não é microgerenciar processo.** Dados de performance de cliente (campanhas, métricas) são visíveis a múltiplos níveis hierárquicos. Dados de execução interna (quem fez o quê, quando, com que dificuldade) são restritos ao par PM ↔ operador.
2. **Cargos acima do Gerente de Projetos (PM) não podem microgerenciar o PM ou seus subordinados.** Visão gerencial é sempre agregada (verde/amarelo/vermelho), nunca no nível de subtarefa, a menos que o usuário faça drill-down deliberado.
3. **Todo colaborador é, antes de tudo, um executor de tarefas.** Independente do cargo, todos possuem um dashboard universal de "minhas tarefas".
4. **O app é fonte da verdade para tarefas, aprovações e histórico. É apenas espelho (read-only) para dados de performance externos.**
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
4. **Chamados** *(a implementar)* — o cliente abre chamados para a equipe Oxford. Chamado não é tarefa: um colaborador (tipicamente PM ou CS) o avalia e, se necessário, cria a tarefa manualmente (ver 5.2).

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

**Importante:** o app nunca executa ações nas plataformas de anúncio. A publicação após aprovação é sempre manual, feita por um colaborador.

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

### 5.5 Chat interno por cliente *(a implementar)*

- Cada cliente tem um chat próprio, com a **equipe Oxford** daquele cliente (PM, gestores e demais envolvidos).
- O cliente **não** participa desse chat nem o enxerga. É estritamente do Modo Interno.
- Visibilidade segue o escopo por cliente já existente (quem não está na equipe do cliente não vê o chat).
- Pontos a definir: histórico, anexos, menções e notificações.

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
| Meta Ads / Google Ads / outras plataformas de anúncio | API somente leitura | Alimentar dashboards de performance (interno e cliente) |
| Ferramentas próprias do cliente (quando disponíveis) | API somente leitura | Complementar dashboard do cliente |
| Active Campaign | Fora do MVP | Pipeline comercial; integração futura na virada lead → cliente |
| Provedores de IA (OpenAI, Anthropic etc.) | API de chamada de modelos *(planejado)* | Executar os agentes de IA (seção 12). Chave cadastrada pela UI e armazenada cifrada |

O app **nunca** escreve ou executa ações nas plataformas de anúncio — é estritamente consumidor de dados para exibição. Isso vale também para os agentes de IA: eles não operam nas plataformas de anúncio.

---

## 9. Requisitos não-funcionais (a validar com o time técnico)

- Registro de log de aprovação deve ser **imutável** (auditável, sem edição/exclusão possível).
- Separação técnica clara entre Modo Cliente e Modo Interno (idealmente domínios/rotas distintos, com controle de acesso rígido).
- Dashboards de performance devem lidar com falha/latência de API externa sem quebrar a experiência (cache, estados de erro claros).
- Sistema de permissões deve ser orientado a dados (tabela cargo → permissões, não hardcoded), para permitir customização pelo Admin sem deploy de código.
- Chaves de API dos provedores de IA devem ser armazenadas cifradas, nunca expostas ao navegador nem aos logs.
- Todo dado enviado a um provedor de IA deve respeitar o escopo do PM que usa o agente (sem cruzar dados entre clientes fora da permissão dele).

---

## 10. Glossário

- **PM** — Gerente de Projetos. Lidera entregas cruzando áreas, reporta ao COO, responsável pela iniciativa de criação de tarefas.
- **Head** — Supervisor técnico de uma área (Tráfego, Design, IA, Programação). Não gerencia pessoas; audita, treina, dá suporte técnico sob demanda.
- **CS** — Customer Success. Ponte de relacionamento pós-venda; notifica e acompanha, não intermedeia aprovações.
- **SOS** — Pedido de ajuda técnica de um operador a um Head, registrado dentro de uma tarefa.
- **5W2H** — Método de estruturação de tarefa: What, Why, Who, Where, When, How, How much.
- **Agente de IA** — assistente configurado dentro do app (prompt, personalidade, provedor e modelo), que executa tarefas atribuídas pelo PM e responde a ele. Nunca interage com o cliente.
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

Os agentes são um recurso do **Modo Interno**, a serviço do **Gerente de Projetos (PM)**. **Nenhum agente interage com o cliente** (nem no portal, nem em canal algum).

### 12.1 Configuração pela interface

- O usuário autorizado cadastra a chave de API de um provedor (OpenAI, Anthropic etc.) diretamente no app. Nenhuma configuração via código ou variável de ambiente.
- O usuário cria o agente pela UI, definindo: nome, prompt/instruções, personalidade, provedor e modelo.
- Quem pode cadastrar provedores e criar agentes é controlado pelo sistema de permissões (seção 7).

### 12.2 Uso

- O PM atribui **tarefas rotineiras** (inclusive recorrentes) a um agente, no mesmo modelo 5W2H das demais tarefas.
- O agente fica à disposição do PM, inclusive no chat interno do cliente (5.5), onde responde ao PM e à equipe Oxford. Nunca ao cliente.
- O PM pode **pedir ajustes** na entrega do agente; o pedido e a nova versão ficam registrados.

### 12.3 Log por agente

Cada agente tem um log auditável com: o que executou, quando, a tarefa relacionada, a entrada/saída e o resultado, incluindo falhas. O log não é editável.

### 12.4 Regras

- Agentes nunca executam ações nas plataformas de anúncio (princípio da seção 8).
- A entrega de um agente passa por revisão humana antes de seguir adiante (ex: virar entregável para o cliente).
- Escopo de dados: o agente só acessa o que o PM que o usa já pode ver.

### 12.5 A definir

- Limites de custo/uso por agente ou por provedor.
- Quais agentes são pessoais do PM e quais são compartilhados.
- Quais dados do cliente podem ser enviados aos provedores externos (privacidade e LGPD).
