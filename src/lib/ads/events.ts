/**
 * Eventos de conversão (sem I/O: usado no servidor e no cliente).
 *
 * Cada plataforma reporta os seus eventos com nomes próprios. Guardamos dois
 * níveis, sempre com quantidade e valor:
 *   - "std.<evento>": padronizado entre plataformas (compra, carrinho,
 *     checkout, visita à página de destino…). Soma na aba Geral.
 *   - "meta.<action_type>" e "gads.<id da ação>": o evento bruto, exatamente
 *     como a plataforma reporta (para quem precisa de um evento específico).
 */

export const STD_EVENTS = [
  { id: "purchase", label: "Compras" },
  { id: "initiate_checkout", label: "Checkouts iniciados" },
  { id: "add_payment_info", label: "Informações de pagamento" },
  { id: "add_to_cart", label: "Adições ao carrinho" },
  { id: "view_content", label: "Visualizações de produto" },
  { id: "landing_page_view", label: "Visitas à página de destino" },
  { id: "page_view", label: "Visualizações de página" },
  { id: "lead", label: "Leads" },
  { id: "message", label: "Conversas iniciadas" },
  { id: "registration", label: "Cadastros" },
  { id: "contact", label: "Contatos" },
  { id: "subscribe", label: "Assinaturas" },
  { id: "search", label: "Buscas no site" },
] as const;
export type StdEventId = (typeof STD_EVENTS)[number]["id"];

export const STD_LABEL: Record<string, string> = Object.fromEntries(
  STD_EVENTS.map((e) => [`std.${e.id}`, e.label]),
);

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

/**
 * Tipos de ação da Meta por evento padronizado, em ordem de preferência. A
 * Meta reporta o mesmo evento sob vários action_types (ex: "omni_purchase" já
 * inclui o "offsite_conversion.fb_pixel_purchase") — somá-los contaria a mesma
 * compra 2 ou 3 vezes. Por isso vale só o primeiro tipo presente de cada grupo.
 */
export const META_STD_TYPES: Partial<Record<StdEventId, string[]>> = {
  purchase: ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"],
  initiate_checkout: [
    "omni_initiated_checkout",
    "initiate_checkout",
    "offsite_conversion.fb_pixel_initiate_checkout",
  ],
  add_payment_info: [
    "add_payment_info",
    "offsite_conversion.fb_pixel_add_payment_info",
  ],
  add_to_cart: ["omni_add_to_cart", "add_to_cart", "offsite_conversion.fb_pixel_add_to_cart"],
  view_content: ["omni_view_content", "view_content", "offsite_conversion.fb_pixel_view_content"],
  landing_page_view: ["omni_landing_page_view", "landing_page_view"],
  lead: ["lead", "onsite_conversion.lead_grouped", "offsite_conversion.fb_pixel_lead"],
  message: ["onsite_conversion.messaging_conversation_started_7d"],
  registration: [
    "omni_complete_registration",
    "complete_registration",
    "offsite_conversion.fb_pixel_complete_registration",
  ],
  contact: ["contact_total", "contact", "offsite_conversion.fb_pixel_contact"],
  subscribe: ["subscribe_total", "subscribe", "offsite_conversion.fb_pixel_subscribe"],
  search: ["omni_search", "search", "offsite_conversion.fb_pixel_search"],
};

/** Nomes em português dos action_types mais comuns da Meta. */
const META_LABELS: Record<string, string> = {
  link_click: "Cliques no link",
  landing_page_view: "Visualizações da página de destino",
  omni_landing_page_view: "Visualizações da página de destino (omni)",
  page_engagement: "Engajamento com a página",
  post_engagement: "Engajamento com a publicação",
  post_reaction: "Reações",
  comment: "Comentários",
  post: "Compartilhamentos",
  "onsite_conversion.post_save": "Salvamentos",
  like: "Curtidas na página",
  video_view: "Visualizações de vídeo (3s)",
  photo_view: "Visualizações de foto",
  purchase: "Compras",
  omni_purchase: "Compras (omni)",
  "offsite_conversion.fb_pixel_purchase": "Compras (pixel)",
  "onsite_web_purchase": "Compras no site",
  add_to_cart: "Adições ao carrinho",
  omni_add_to_cart: "Adições ao carrinho (omni)",
  "offsite_conversion.fb_pixel_add_to_cart": "Adições ao carrinho (pixel)",
  initiate_checkout: "Finalizações de compra iniciadas",
  omni_initiated_checkout: "Finalizações de compra iniciadas (omni)",
  "offsite_conversion.fb_pixel_initiate_checkout": "Finalizações de compra iniciadas (pixel)",
  add_payment_info: "Informações de pagamento adicionadas",
  "offsite_conversion.fb_pixel_add_payment_info": "Informações de pagamento (pixel)",
  view_content: "Visualizações de conteúdo",
  omni_view_content: "Visualizações de conteúdo (omni)",
  "offsite_conversion.fb_pixel_view_content": "Visualizações de conteúdo (pixel)",
  lead: "Leads",
  "onsite_conversion.lead_grouped": "Leads (formulário)",
  "offsite_conversion.fb_pixel_lead": "Leads (pixel)",
  "onsite_conversion.messaging_conversation_started_7d": "Conversas iniciadas",
  "onsite_conversion.messaging_first_reply": "Primeiras respostas em conversas",
  complete_registration: "Cadastros concluídos",
  omni_complete_registration: "Cadastros concluídos (omni)",
  "offsite_conversion.fb_pixel_complete_registration": "Cadastros concluídos (pixel)",
  search: "Buscas",
  omni_search: "Buscas (omni)",
  "offsite_conversion.fb_pixel_search": "Buscas (pixel)",
  contact_total: "Contatos",
  subscribe_total: "Assinaturas",
  "offsite_conversion.fb_pixel_custom": "Conversões personalizadas (pixel)",
};

export function metaEventLabel(actionType: string): string {
  return META_LABELS[actionType] ?? actionType;
}

interface MetaAction {
  action_type: string;
  value: string;
}

function pick(list: MetaAction[] | undefined, types: string[] | undefined): number | null {
  if (!list || !types) return null;
  for (const type of types) {
    const hit = list.find((a) => a.action_type === type);
    if (hit) return Number(hit.value || 0);
  }
  return null;
}

/** Eventos (padronizados + brutos) de uma linha de insights da Meta. */
export function metaEvents(actions?: MetaAction[], values?: MetaAction[]) {
  const events: Record<string, number> = {};
  const eventValues: Record<string, number> = {};
  for (const a of actions ?? []) events[`meta.${a.action_type}`] = Number(a.value || 0);
  for (const a of values ?? []) eventValues[`meta.${a.action_type}`] = Number(a.value || 0);
  for (const [id, types] of Object.entries(META_STD_TYPES)) {
    const count = pick(actions, types);
    if (count !== null) events[`std.${id}`] = count;
    const value = pick(values, types);
    if (value !== null) eventValues[`std.${id}`] = value;
  }
  return { events, eventValues };
}

// ---------------------------------------------------------------------------
// Google Ads
// ---------------------------------------------------------------------------

/** Categoria da ação de conversão do Google → evento padronizado. */
export const GOOGLE_CATEGORY_STD: Record<string, StdEventId> = {
  PURCHASE: "purchase",
  STORE_SALE: "purchase",
  BEGIN_CHECKOUT: "initiate_checkout",
  ADD_TO_CART: "add_to_cart",
  PAGE_VIEW: "page_view",
  SUBMIT_LEAD_FORM: "lead",
  IMPORTED_LEAD: "lead",
  QUALIFIED_LEAD: "lead",
  CONVERTED_LEAD: "lead",
  PHONE_CALL_LEAD: "lead",
  REQUEST_QUOTE: "lead",
  BOOK_APPOINTMENT: "lead",
  SIGNUP: "registration",
  CONTACT: "contact",
  SUBSCRIBE_PAID: "subscribe",
};

// ---------------------------------------------------------------------------
// Rótulos e opções
// ---------------------------------------------------------------------------

/** Plataforma de uma chave de evento ("std" vale para todas). */
export function eventPlatform(key: string): "std" | "meta_ads" | "google_ads" {
  if (key.startsWith("meta.")) return "meta_ads";
  if (key.startsWith("gads.")) return "google_ads";
  return "std";
}

export function eventLabel(key: string, labels?: Record<string, string>): string {
  if (STD_LABEL[key]) return STD_LABEL[key];
  if (labels?.[key]) return labels[key];
  if (key.startsWith("meta.")) return metaEventLabel(key.slice(5));
  if (key.startsWith("gads.")) return `Conversão ${key.slice(5)}`;
  return key;
}

export interface EventOption {
  key: string;
  label: string;
  platform: "std" | "meta_ads" | "google_ads";
}

interface PayloadLike {
  totals: { events?: Record<string, number> };
  eventLabels?: Record<string, string>;
}

/** Junta os rótulos de eventos de todos os payloads (para nomear KPIs). */
export function collectEventLabels(payloads: (PayloadLike | undefined)[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of payloads) Object.assign(out, p?.eventLabels ?? {});
  return out;
}

/**
 * Eventos disponíveis para escolher como KPI: todos os padronizados + os
 * brutos que apareceram nos dados do cliente.
 */
export function eventOptions(payloads: (PayloadLike | undefined)[]): EventOption[] {
  const labels = collectEventLabels(payloads);
  const raw = new Set<string>();
  for (const p of payloads) {
    for (const key of Object.keys(p?.totals.events ?? {})) {
      if (!key.startsWith("std.")) raw.add(key);
    }
  }
  const std = STD_EVENTS.map((e) => ({
    key: `std.${e.id}`,
    label: e.label,
    platform: "std" as const,
  }));
  const rest = [...raw]
    .map((key) => ({ key, label: eventLabel(key, labels), platform: eventPlatform(key) }))
    .sort((a, b) => a.platform.localeCompare(b.platform) || a.label.localeCompare(b.label, "pt-BR"));
  return [...std, ...rest];
}

/** Só os eventos com alguma ocorrência nos dados (para seletores rápidos). */
export function eventsWithData(payloads: (PayloadLike | undefined)[]): EventOption[] {
  const seen = new Set<string>();
  for (const p of payloads) {
    for (const [key, n] of Object.entries(p?.totals.events ?? {})) if (n > 0) seen.add(key);
  }
  return eventOptions(payloads).filter((e) => seen.has(e.key));
}
