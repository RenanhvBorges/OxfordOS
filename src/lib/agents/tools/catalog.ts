/**
 * Catálogo das ferramentas que um agente pode receber (escolhidas no formulário).
 * Puro (sem dependências do servidor): usado também na tela.
 *
 * "writes" = grava algo. Ferramentas que gravam só existem para o DONO do agente:
 * quem chama o agente num chat da equipe sem ser o dono recebe apenas as de leitura
 * (a regra é imposta no código, em registry.ts, e não só no prompt).
 */

export interface ToolCatalogEntry {
  key: string;
  label: string;
  description: string;
  group: "documentos" | "diretrizes" | "memoria" | "campanhas" | "supervisao" | "acoes";
  writes: boolean;
  /** Prevista para uma próxima etapa (aparece desabilitada na tela). */
  comingSoon?: boolean;
}

export const TOOL_CATALOG: ToolCatalogEntry[] = [
  {
    key: "documentos_ler",
    label: "Ler documentos dos clientes",
    description: "Lista e lê os documentos (e as diretrizes publicadas) dos clientes vinculados ao agente.",
    group: "documentos",
    writes: false,
  },
  {
    key: "documentos_escrever",
    label: "Criar e editar documentos",
    description: "Grava arquivos nos clientes vinculados (relatórios, dados do dia, diagnósticos). Cada gravação cria uma versão.",
    group: "documentos",
    writes: true,
  },
  {
    key: "diretrizes_propor",
    label: "Propor rascunho das diretrizes",
    description: "Escreve o rascunho das diretrizes estratégicas do cliente. Só o PM publica.",
    group: "diretrizes",
    writes: true,
  },
  {
    key: "memoria",
    label: "Atualizar a própria memória",
    description: "Guarda anotações que o agente consulta em todas as execuções.",
    group: "memoria",
    writes: true,
  },
  {
    key: "campanhas_ler",
    label: "Ler dados de campanhas",
    description: "Métricas por campanha e por dia (Meta e Google Ads).",
    group: "campanhas",
    writes: false,
    comingSoon: true,
  },
  {
    key: "agentes_supervisionar",
    label: "Supervisionar outros agentes",
    description: "Lê execuções, ações e documentos dos seus outros agentes.",
    group: "supervisao",
    writes: false,
    comingSoon: true,
  },
  {
    key: "acoes_plataformas",
    label: "Executar ações nas plataformas",
    description: "Pausar, ajustar orçamento etc., com log imutável e desfazer.",
    group: "acoes",
    writes: true,
    comingSoon: true,
  },
];

export const GROUP_LABEL: Record<ToolCatalogEntry["group"], string> = {
  documentos: "Documentos",
  diretrizes: "Diretrizes do cliente",
  memoria: "Memória",
  campanhas: "Campanhas",
  supervisao: "Supervisão",
  acoes: "Ações",
};

/** Chaves que o servidor aceita gravar num agente (as "em breve" ficam de fora). */
export const SELECTABLE_TOOL_KEYS = TOOL_CATALOG.filter((t) => !t.comingSoon).map((t) => t.key);

export function isSelectableTool(key: string): boolean {
  return SELECTABLE_TOOL_KEYS.includes(key);
}
