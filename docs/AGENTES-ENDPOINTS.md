# Agentes de IA — referência de endpoints das plataformas

Base para o catálogo de ações dos agentes (PRD §12). Fonte: MCPs de Meta Ads e
Google Ads usados pela Oxford (mesmas credenciais). Documento de referência:
nada aqui está implementado ainda.

## Meta Ads (Marketing API / Graph API)

Fonte: `meta-ads-mcp` (Python, 62 tools). Base: `https://graph.facebook.com/{versão}`.
O MCP declara `v27.0` no README, mas o padrão no código é `v25.0`; o OxfordOS usa
`META_API_VERSION` (`.env.example` sugere `v26.0`). **Versão a confirmar antes de implementar.**

Autenticação: `access_token` (escopo `ads_management` para escrita) e, se
`META_APP_SECRET` existir, `appsecret_proof` = HMAC-SHA256(app_secret, token).
O OxfordOS já suporta os dois (`lib/ads/meta.ts`, `lib/ads/credentials.ts`).

### Leitura (análise — liberada a qualquer agente)

| Uso | Método e caminho |
|---|---|
| Campanhas da conta | `GET /{act_id}/campaigns` |
| Conjuntos | `GET /{campaign_id}/adsets` ou `GET /{act_id}/adsets` |
| Anúncios | `GET /{adset_id}/ads`, `/{campaign_id}/ads` ou `/{act_id}/ads` |
| Detalhe de um objeto | `GET /{id}?fields=...` |
| Métricas (insights) | `GET /{node}/insights` (`level`, `date_preset`/`time_range`, `breakdowns`, `time_increment`) |
| Motivo de reprovação | `GET /{ad_id}` (campos de review) |
| Estimativa de entrega | `GET /{adset_id}/delivery_estimate` |
| Histórico de alterações da conta | `GET /{act_id}/activities` |

Campos úteis de campanha: `status, effective_status, daily_budget, lifetime_budget,
budget_remaining, bid_strategy, spend_cap, start_time, stop_time`.

### Escrita — candidatas ao catálogo de ações

Todas as atualizações são `POST /{id}` com os campos a alterar.
**Orçamentos e lances são em centavos** (unidade mínima da moeda da conta).

| Ação | Objeto | Campos | Risco |
|---|---|---|---|
| Pausar | campanha / conjunto / anúncio | `status=PAUSED` | Baixo (reversível) |
| Ativar | campanha / conjunto / anúncio | `status=ACTIVE` | Alto (volta a gastar) |
| Alterar orçamento | campanha (CBO) ou conjunto | `daily_budget` / `lifetime_budget` | Alto |
| Alterar lance | conjunto (ou campanha) | `bid_amount`, `bid_strategy` | Alto |
| Limite de gasto | campanha | `spend_cap` | Médio |
| Datas | conjunto / campanha | `end_time` / `stop_time` | Médio |
| Renomear | qualquer | `name` | Baixo |
| Segmentação | conjunto | `targeting` (JSON) | Alto |
| Duplicar | campanha / conjunto / anúncio | `POST /{id}/copies` (`status_option=PAUSED`) | Médio |
| Criar | campanha / conjunto / anúncio / criativo | `POST /{act_id}/campaigns` · `/adsets` · `/ads` · `/adcreatives` (criar sempre `PAUSED`) | Alto |

| Upload de mídia | conta | `POST /{act_id}/adimages` · `/advideos` | Baixo (necessário para criar criativos) |

### Irreversíveis (habilitáveis pelo PM, sinalizadas na interface)

| Ação | Método e caminho | Observação |
|---|---|---|
| Excluir campanha / conjunto / anúncio / criativo | `DELETE /{id}` (ou `status=DELETED`) | Excluir campanha apaga em cascata conjuntos e anúncios. Não há como desfazer |
| Excluir público | `DELETE /{audience_id}` | Não há como desfazer |

### Dados pessoais (habilitáveis pelo PM, sinalizadas na interface)

| Ação | Método e caminho | Observação |
|---|---|---|
| Criar público personalizado / semelhante | `POST /{act_id}/customaudiences` | Semelhante não usa PII diretamente |
| Adicionar / remover pessoas do público | `POST` / `DELETE /{audience_id}/users` | Dados com hash SHA-256 (exigência da Meta) |
| Compartilhar público com outra conta | `POST /{audience_id}/adaccounts` | |
| Conjuntos de eventos offline | `GET|POST /{business_id}/offline_conversion_data_sets` | |
| Enviar conversões offline | `POST /{dataset_id}/events` | Dados com hash SHA-256 |
| Ler leads (Lead Ads) | `GET /{page_id}/leadgen_forms`, `GET /{form_id}/leads` | Leitura de dados pessoais |

Proposta (a validar): os dados pessoais são processados e enviados pelo servidor do
OxfordOS; o modelo de IA só decide a ação (ex: "adicionar a lista X ao público Y")
e nunca recebe os dados brutos.

### Não incluídos (sem uso para os agentes)

- `graph_api_request` / `batch_request` (`POST /`): acesso genérico a qualquer endpoint,
  o que tornaria a lista de ações permitidas inútil.
- Gestão de token (`/debug_token`, `/oauth/access_token`): a credencial é da Oxford,
  gerida em *Administração → Integrações*.

### Notas de implementação

- **Valor anterior:** antes de cada escrita, `GET /{id}?fields=<campos alterados>` para gravar
  o "antes" no log imutável (PRD §12.3) e permitir reverter.
- **Token fora da URL:** o MCP envia o token na query string; no OxfordOS, preferir corpo do POST
  (form) para o token não aparecer em logs de requisição.
- Erros da Graph API vêm em `{ error: { message, code, error_subcode, error_user_msg, fbtrace_id } }`;
  `error_user_msg` é a mensagem legível para mostrar ao PM.

## Google Ads (Google Ads API)

Fonte: `google_ads_mcp` (Python, `server.py`, 25 tools). O MCP usa a biblioteca oficial
`google-ads` (gRPC); o OxfordOS usa a **API REST** (`lib/ads/google.ts`). Abaixo, cada operação
com o equivalente REST: `POST https://googleads.googleapis.com/{versão}/customers/{customerId}/{recurso}:mutate`.
Versão no OxfordOS: `GOOGLE_ADS_API_VERSION` (padrão `v25`). **Confirmar a versão e o formato
REST de cada mutate na documentação oficial antes de implementar.**

Autenticação (já existente no OxfordOS): access token via refresh token OAuth (escopo `adwords`,
que permite escrita), header `developer-token` e `login-customer-id` (MCC).

**Valores em micros:** R$ 1,00 = `1_000_000`. Vale para orçamento, lances e CPA alvo.

### Leitura (análise — liberada a qualquer agente)

Tudo via `POST /customers/{id}/googleAds:searchStream` com GAQL (o OxfordOS já usa):

| Uso (tool do MCP) | Recurso GAQL |
|---|---|
| Campanhas, detalhe (`list_campaigns`, `get_campaign`) | `campaign`, `campaign_budget` |
| Grupos de anúncios (`list_ad_groups`) | `ad_group` |
| Anúncios (`list_ads`) | `ad_group_ad` |
| Palavras-chave (`list_keywords`) | `ad_group_criterion` (tipo KEYWORD) |
| Resumo da conta, desempenho por dia | `customer`, `campaign` + `segments.date` |
| Ações de conversão | `conversion_action` |
| Orçamentos órfãos | `campaign_budget` sem campanha |

O MCP também tem `custom_query` (GAQL livre). Para os agentes, preferir consultas fixas: GAQL
livre é só leitura, mas pode puxar dados fora do que o agente precisa.

### Escrita — candidatas ao catálogo de ações

Atualizações usam `update` + `updateMask` (só os campos alterados).

| Ação (tool do MCP) | Recurso `:mutate` | Campos | Risco |
|---|---|---|---|
| Pausar / ativar campanha (`update_campaign_status`) | `campaigns` | `status` = `PAUSED` / `ENABLED` | Pausar: baixo · Ativar: alto |
| Alterar orçamento diário (`update_campaign`) | `campaignBudgets` | `amount_micros` | Alto. O orçamento é um recurso separado e pode ser **compartilhado** entre campanhas: alterar afeta todas |
| Renomear campanha | `campaigns` | `name` | Baixo |
| Criar campanha (`create_campaign`) | `campaignBudgets` + `campaigns` | orçamento, canal, estratégia de lance (CPA/ROAS alvo), status | Alto (o MCP desfaz o orçamento se a campanha falhar) |
| Criar / editar grupo de anúncios (`create_ad_group`, `update_ad_group`) | `adGroups` | `name`, `status`, `cpc_bid_micros` | Médio a alto |
| Adicionar palavras-chave (`add_keywords`) | `adGroupCriteria` (create) | texto, tipo de correspondência, lance | Médio |
| Editar palavra-chave (`update_keyword`) | `adGroupCriteria` (update) | `status`, `cpc_bid_micros` | Médio |
| Criar anúncio responsivo de pesquisa (`create_responsive_search_ad`) | `adGroupAds` | títulos, descrições, URL final | Médio |
| Pausar / ativar anúncio (`update_ad_status`) | `adGroupAds` | `status` | Pausar: baixo · Ativar: alto |

### Irreversíveis (habilitáveis pelo PM, sinalizadas na interface)

| Ação (tool do MCP) | Recurso `:mutate` | Observação |
|---|---|---|
| Remover palavras-chave (`remove_keywords`) | `adGroupCriteria` (`remove`) | Não há como desfazer; recriar gera outro ID |
| Excluir orçamento órfão (`delete_budget`) | `campaignBudgets` (`remove`) | Só orçamentos sem campanha |
| Remover campanha / grupo / anúncio | `status = REMOVED` | O MCP **não** oferece; existe na API. Não há como desfazer |

### Dados pessoais / conversões offline (habilitáveis pelo PM, sinalizadas na interface)

| Ação (tool do MCP) | Endpoint | Observação |
|---|---|---|
| Enviar conversões de clique (`upload_click_conversions`) | `customers/{id}:uploadClickConversions` | Segundo o MCP, **fechado para integrações novas desde 15/06/2026**. Não usar |
| Enviar eventos offline (`ingest_offline_events`) | `POST https://datamanager.googleapis.com/v1/events:ingest` (Data Manager API) | Substituto do anterior. Usa `gclid` + ação + data/hora + valor; `transactionId` derivado para evitar duplicatas. **Exige o escopo extra `https://www.googleapis.com/auth/datamanager` no refresh token**, que o OxfordOS hoje não pede |

### Notas de implementação

- **Valor anterior:** antes de cada `mutate`, ler o estado atual via GAQL (ex: `campaign.status`,
  `campaign_budget.amount_micros`) para o log imutável e a reversão.
- **Orçamento compartilhado:** antes de alterar `amount_micros`, checar
  `campaign_budget.explicitly_shared` e quantas campanhas usam o orçamento, e mostrar isso no log.
- Erros: o REST devolve `error.details[].errors[]` com `errorCode` e `message`; usar `message`
  para o PM. Envios em lote usam `partialFailure` (falhas por item).
