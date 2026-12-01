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

## Google Ads

Aguardando o MCP de referência.
