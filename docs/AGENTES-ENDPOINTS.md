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

### Fora do catálogo (o agente nunca terá)

- `DELETE /{id}` (campanha, conjunto, anúncio, criativo, público) e `status=DELETED`: irreversível.
- `graph_api_request` / `batch_request` (`POST /`): acesso genérico a qualquer endpoint.
- Públicos com dados pessoais (`POST|DELETE /{audience_id}/users`) e conversões offline
  (`POST /{dataset_id}/events`): envolvem PII de clientes finais.
- Token (`/debug_token`, `/oauth/access_token`), upload de mídia, Lead Ads (dados pessoais).

### Notas de implementação

- **Valor anterior:** antes de cada escrita, `GET /{id}?fields=<campos alterados>` para gravar
  o "antes" no log imutável (PRD §12.3) e permitir reverter.
- **Token fora da URL:** o MCP envia o token na query string; no OxfordOS, preferir corpo do POST
  (form) para o token não aparecer em logs de requisição.
- Erros da Graph API vêm em `{ error: { message, code, error_subcode, error_user_msg, fbtrace_id } }`;
  `error_user_msg` é a mensagem legível para mostrar ao PM.

## Google Ads

Aguardando o MCP de referência.
