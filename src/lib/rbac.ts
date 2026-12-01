/**
 * OxfordOS — Catálogo de permissões e cargos (fonte da verdade)
 *
 * Este arquivo é a fonte única para o *seed* do banco. Em runtime, as
 * permissões efetivas são sempre lidas das tabelas (role_permissions),
 * porque o Admin pode customizá-las pela UI sem deploy (requisito §9).
 * Aqui ficam apenas o catálogo fechado e as atribuições PADRÃO por cargo.
 */

// ---------------------------------------------------------------------------
// Catálogo de permissões, por módulo (seção 7 do PRD)
// ---------------------------------------------------------------------------

export const PERMISSIONS = {
  // Módulo Tarefas — o núcleo do produto
  "tarefas.criar": "Criar tarefas",
  "tarefas.criar_para_outros": "Criar tarefa atribuída a outro colaborador",
  "tarefas.ver_proprias": 'Ver as próprias tarefas (dashboard "Minhas Tarefas")',
  "tarefas.ver_area": "Ver a fila da própria área/time",
  "tarefas.ver_cliente": "Ver todas as tarefas dos próprios clientes/projetos",
  "tarefas.ver_todas": "Ver tarefas de toda a empresa",
  "tarefas.editar": "Editar tarefas",
  "tarefas.atribuir": "Atribuir ou reatribuir responsável de tarefa",
  "tarefas.excluir": "Excluir tarefas",

  // Módulo Clientes
  "clientes.ver": "Ver clientes",
  "clientes.criar": "Cadastrar novos clientes",
  "clientes.editar": "Editar dados de clientes",
  "clientes.gerenciar_integracoes":
    "Ver e editar credenciais de API das plataformas do cliente",
  "clientes.excluir":
    "Excluir clientes definitivamente (com tarefas, entregáveis e integrações)",
  "clientes.definir_kpis":
    "Definir os KPIs e gráficos do dashboard interno do cliente",

  // Módulo Entregáveis / Aprovações
  "entregaveis.criar": "Criar entregável para aprovação do cliente",
  "entregaveis.enviar_cliente": "Enviar entregável para aprovação do cliente",
  "entregaveis.aprovar_interno":
    "Aprovar entregável internamente (sem gate obrigatório no MVP)",
  "entregaveis.ver_log": "Ver histórico/log de decisões de aprovação",

  // Módulo Performance (dashboards read-only)
  "performance.ver_cliente": "Ver dashboard de performance de um cliente",
  "performance.ver_carteira": "Ver performance agregada da própria carteira",

  // Módulo Head (auditoria e suporte técnico)
  "head.receber_sos": "Receber pedidos de SOS de operadores",
  "head.auditar": "Auditar entregas por amostragem",
  "head.ver_treinamento": "Ver indicadores de treinamento da própria área",

  // Módulo Gestão (dashboards gerenciais agregados)
  "gestao.ver_setor": "Ver dashboard gerencial do próprio macro-setor",
  "gestao.ver_empresa": "Ver dashboard gerencial de toda a empresa",

  // Módulo Agentes de IA (PRD §12)
  "agentes.gerenciar": "Criar e usar agentes de IA próprios (chaves de provedor, prompt, log)",
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;

/** Deriva o módulo a partir da chave "modulo.acao". */
export function permissionModule(key: string): string {
  return key.split(".")[0];
}

// Toda pessoa é executora de tarefas: baseline concedido a qualquer cargo
// (Princípio de design 3 — dashboard universal "Minhas Tarefas").
const BASELINE: PermissionKey[] = ["tarefas.ver_proprias", "tarefas.criar"];

// ---------------------------------------------------------------------------
// Cargos do organograma (seção 3.1) + permissões padrão (seção 3.3)
// ---------------------------------------------------------------------------

export type Sector =
  | "c_level"
  | "operacoes"
  | "comercial"
  | "marketing"
  | "financeiro";

export interface RoleDef {
  key: string;
  name: string;
  sector: Sector;
  description: string;
  /** Permissões padrão além do BASELINE. Admins (is_admin) ignoram isto. */
  permissions: PermissionKey[];
  /**
   * Cargo habilitado no sistema (padrão: sim). Foco atual: setor de
   * Operações — cargos de outros setores ficam desativados (sem acesso e
   * ocultos nas telas de Admin) até esses setores entrarem no app.
   */
  active?: boolean;
}

export const ROLES: RoleDef[] = [
  // ----- C-LEVEL -----
  {
    key: "ceo",
    name: "CEO — Diretor Executivo",
    sector: "c_level",
    description: "Dono. Visão gerencial agregada de toda a empresa. Admin.",
    permissions: ["gestao.ver_empresa"],
  },
  {
    key: "coo",
    name: "COO — Diretor de Operações",
    sector: "c_level",
    description:
      "Mesmo nível de detalhe do PM, agregado a toda a carteira de Operações. Admin.",
    permissions: [
      "gestao.ver_empresa",
      "gestao.ver_setor",
      "tarefas.ver_todas",
      "clientes.ver",
      "performance.ver_carteira",
      "performance.ver_cliente",
      "entregaveis.ver_log",
    ],
  },
  {
    key: "cfo",
    name: "CFO — Diretor Financeiro",
    sector: "financeiro",
    description: "Dashboard gerencial do próprio macro-setor.",
    permissions: ["gestao.ver_setor"],
    active: false,
  },
  {
    key: "cmo",
    name: "CMO — Diretor de Marketing",
    sector: "marketing",
    description:
      "Marketing da própria Oxford. Dashboard gerencial do próprio setor.",
    permissions: ["gestao.ver_setor"],
    active: false,
  },
  {
    key: "cso",
    name: "CSO — Diretor de Vendas",
    sector: "comercial",
    description: "Dashboard gerencial do próprio macro-setor.",
    permissions: ["gestao.ver_setor"],
    active: false,
  },

  // ----- HEADS (supervisores técnicos de área) -----
  {
    key: "head_trafego",
    name: "Head de Tráfego",
    sector: "operacoes",
    description:
      "Supervisor técnico de Tráfego. Audita qualidade, treina, dá suporte (SOS). Não gerencia pessoas nem prazos.",
    permissions: ["head.receber_sos", "head.auditar", "head.ver_treinamento"],
  },
  {
    key: "head_design",
    name: "Head de Design",
    sector: "operacoes",
    description:
      "Supervisor técnico de Design. Audita qualidade, treina, dá suporte (SOS).",
    permissions: ["head.receber_sos", "head.auditar", "head.ver_treinamento"],
  },
  {
    key: "head_ia",
    name: "Head de IA",
    sector: "operacoes",
    description:
      "Supervisor técnico de IA. Audita qualidade, treina, dá suporte (SOS).",
    permissions: ["head.receber_sos", "head.auditar", "head.ver_treinamento"],
  },
  {
    key: "head_programacao",
    name: "Head de Programação",
    sector: "operacoes",
    description:
      "Supervisor técnico de Programação. Audita qualidade, treina, dá suporte (SOS).",
    permissions: ["head.receber_sos", "head.auditar", "head.ver_treinamento"],
  },

  // ----- LIDERANÇA INTERMEDIÁRIA -----
  {
    key: "pm",
    name: "Gerente de Projetos (PM)",
    sector: "operacoes",
    description:
      "Lidera entregas cruzando áreas, reporta ao COO. Responsável pela iniciativa de criação de tarefas.",
    permissions: [
      "tarefas.criar_para_outros",
      "tarefas.ver_cliente",
      "tarefas.editar",
      "tarefas.atribuir",
      "clientes.ver",
      "clientes.criar",
      "clientes.editar",
      "clientes.gerenciar_integracoes",
      "clientes.excluir",
      "clientes.definir_kpis",
      "entregaveis.criar",
      "entregaveis.enviar_cliente",
      "entregaveis.aprovar_interno",
      "entregaveis.ver_log",
      "performance.ver_carteira",
      "performance.ver_cliente",
      "agentes.gerenciar",
    ],
  },

  // ----- OPERADORES -----
  {
    key: "gestor_trafego",
    name: "Gestor de Tráfego",
    sector: "operacoes",
    description:
      "Executa e gerencia campanhas. Só enxerga os clientes em que está elencado (equipe do cliente).",
    permissions: [
      "tarefas.ver_area",
      "clientes.ver",
      "entregaveis.criar",
      "performance.ver_cliente",
    ],
  },
  {
    key: "designer",
    name: "Designer",
    sector: "operacoes",
    description: "Produz peças de design. Vê a própria fila e produção da área.",
    permissions: ["tarefas.ver_area", "entregaveis.criar"],
  },
  {
    key: "editor",
    name: "Editor",
    sector: "operacoes",
    description: "Edita vídeos e conteúdos. Vê a própria fila e produção da área.",
    permissions: ["tarefas.ver_area", "entregaveis.criar"],
  },
  {
    key: "programador",
    name: "Programador",
    sector: "operacoes",
    description:
      "Desenvolve landing pages e integrações. Vê a própria fila e produção da área.",
    permissions: ["tarefas.ver_area", "entregaveis.criar"],
  },

  // ----- COMERCIAL / PÓS-VENDA -----
  {
    key: "cs",
    name: "Customer Success (CS)",
    sector: "comercial",
    description:
      "Ponte de relacionamento pós-venda. Acompanha status de aprovações por cliente; notifica, não intermedeia.",
    permissions: ["entregaveis.ver_log", "clientes.ver"],
  },
  {
    key: "closer",
    name: "Closer",
    sector: "comercial",
    description: "Fora do fluxo operacional no MVP (pipeline no Active Campaign).",
    permissions: [],
    active: false,
  },
  {
    key: "sdr",
    name: "SDR",
    sector: "comercial",
    description: "Fora do fluxo operacional no MVP (pipeline no Active Campaign).",
    permissions: [],
    active: false,
  },
];

/** Cargos cujos titulares recebem a flag is_admin no seed (decisão D8). */
export const ADMIN_ROLE_KEYS = ["ceo", "coo"] as const;

/** Retorna as permissões padrão de um cargo, incluindo o baseline. */
export function defaultPermissionsFor(role: RoleDef): PermissionKey[] {
  return Array.from(new Set([...BASELINE, ...role.permissions]));
}
