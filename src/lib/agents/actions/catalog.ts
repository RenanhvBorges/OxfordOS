/**
 * Catálogo das ações que um agente pode executar nas plataformas de anúncio e das
 * travas por agente. Puro (sem servidor): usado também na tela.
 */

export interface ActionCatalogEntry {
  key: "pausar" | "ativar" | "orcamento";
  label: string;
  description: string;
  risk: "baixo" | "alto";
}

export const ACTION_CATALOG: ActionCatalogEntry[] = [
  {
    key: "pausar",
    label: "Pausar campanha, conjunto ou anúncio",
    description: "Reversível: o PM pode ativar de novo (ou desfazer pelo log).",
    risk: "baixo",
  },
  {
    key: "ativar",
    label: "Ativar campanha, conjunto ou anúncio",
    description: "Alto risco: volta a gastar verba.",
    risk: "alto",
  },
  {
    key: "orcamento",
    label: "Alterar orçamento diário",
    description: "Alto risco: limitado por variação máxima e uma mudança por objeto a cada 24h.",
    risk: "alto",
  },
];

export type ActionKey = ActionCatalogEntry["key"];
export const ACTION_KEYS: ActionKey[] = ACTION_CATALOG.map((a) => a.key);

export function isActionKey(v: unknown): v is ActionKey {
  return typeof v === "string" && (ACTION_KEYS as string[]).includes(v);
}

/** Travas por agente (guardadas em ai_agents.limits). */
export interface ActionLimits {
  /** Padrão ligado: o agente "age", o log registra, mas nada é enviado à plataforma. */
  simulate: boolean;
  maxActionsPerRun: number;
  maxActionsPerDay: number;
  /** Variação máxima de orçamento por ação, em % do valor atual. */
  maxBudgetChangePct: number;
}

export const DEFAULT_ACTION_LIMITS: ActionLimits = {
  simulate: true,
  maxActionsPerRun: 5,
  maxActionsPerDay: 20,
  maxBudgetChangePct: 20,
};

export const ACTION_LIMIT_BOUNDS = {
  maxActionsPerRun: { min: 1, max: 50 },
  maxActionsPerDay: { min: 1, max: 500 },
  maxBudgetChangePct: { min: 1, max: 100 },
} as const;

export type ObjectType = "campanha" | "conjunto" | "anuncio";
export const OBJECT_TYPES: ObjectType[] = ["campanha", "conjunto", "anuncio"];

export const OBJECT_LABEL: Record<ObjectType, string> = {
  campanha: "campanha",
  conjunto: "conjunto de anúncios / grupo de anúncios",
  anuncio: "anúncio",
};
