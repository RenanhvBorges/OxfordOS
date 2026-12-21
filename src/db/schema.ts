import {
  pgTable,
  text,
  timestamp,
  boolean,
  uuid,
  primaryKey,
  uniqueIndex,
  index,
  jsonb,
  integer,
  pgPolicy,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

/**
 * OxfordOS — Schema Fase 0 (Fundação)
 *
 * Entidades: identidade (users/sessions/accounts/invitations),
 * organização (roles, permissions e as tabelas de junção que tornam
 * as permissões orientadas a dados — editáveis pelo Admin sem deploy),
 * e clientes.
 *
 * As tabelas de autenticação seguem o contrato do Better Auth.
 */

// ---------------------------------------------------------------------------
// Organizações (multi-tenant — docs/escala/adr/0001 e 0003)
// ---------------------------------------------------------------------------

/**
 * Id fixo da organização Oxford (primeira organização da plataforma). Todo
 * dado existente pertence a ela; é também o default de `organization_id`
 * durante a transição (código antigo continua gravando para a Oxford).
 */
export const OXFORD_ORG_ID = "00000000-0000-0000-0000-000000000001";

export const ORG_STATUS = ["trial", "ativa", "suspensa", "cancelada"] as const;
export type OrgStatus = (typeof ORG_STATUS)[number];

/**
 * Coluna de organização das tabelas tenant.
 *
 * Default = organização da transação (`app.org_id`, marcada por `withTenant`).
 * Sem organização marcada → NULL → o NOT NULL barra o INSERT (falha fechada).
 * Até a 2e (contrair, ADR-0003) o default era a Oxford: um insert que
 * esquecesse a org gravava em silêncio na Oxford. Mudar o default só altera o
 * catálogo: não reescreve a tabela nem toca as linhas existentes.
 */
const organizationIdColumn = () =>
  uuid("organization_id")
    .notNull()
    .default(sql`nullif(current_setting('app.org_id', true), '')::uuid`)
    .references(() => organizations.id);

/**
 * RLS (Fase 2c, ADR-0001): política única das tabelas tenant. Cada linha só é
 * vista e gravada na transação cuja organização (`app.org_id`, definida por
 * `withTenant`) é a dela. Sem organização definida → NULL → nenhuma linha
 * (falha fechada). Vale para quem não é dono das tabelas (papel
 * `oxfordos_app`, a partir da 2d); o dono — quem roda as migrações e, até a
 * 2d, o app — não é filtrado, porque as tabelas NÃO usam FORCE.
 * Toda tabela com `organizationIdColumn()` precisa desta política
 * (o teste de schema confere).
 */
const tenantPolicy = () =>
  pgPolicy("isolamento_por_organizacao", {
    as: "permissive",
    for: "all",
    to: "public",
    using: sql`organization_id = nullif(current_setting('app.org_id', true), '')::uuid`,
    withCheck: sql`organization_id = nullif(current_setting('app.org_id', true), '')::uuid`,
  });

/** Tabelas globais (sem organization_id). Todas as demais são tenant. */
export const GLOBAL_TABLES = [
  "users",
  "sessions",
  "accounts",
  "verifications",
  "permissions",
  "organizations",
  "organization_members",
] as const;

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  // Usado na URL do portal (/portal/<slug>). Imutável após criado.
  slug: text("slug").notNull().unique(),
  status: text("status").$type<OrgStatus>().notNull().default("ativa"),
  trialEndsAt: timestamp("trial_ends_at"),
  // Configurações da organização (marca, expediente...) — Fase 3.
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Filiação usuário ↔ organização. Admin e ativo passam a ser por
 * organização (hoje ficam em users.is_admin / users.is_active, globais).
 */
export const organizationMembers = pgTable(
  "organization_members",
  {
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    isAdmin: boolean("is_admin").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.userId] }),
    index("organization_members_user_idx").on(t.userId),
  ],
);

// ---------------------------------------------------------------------------
// Identidade / Autenticação (contrato Better Auth)
// ---------------------------------------------------------------------------

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  // Admin do sistema (CEO, fundadores, COO). Independente de cargo (decisão D8).
  isAdmin: boolean("is_admin").notNull().default(false),
  // Colaborador desativado perde acesso mas é preservado para auditoria.
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  // Hash da senha (fluxo e-mail/senha para colaboradores).
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verifications = pgTable("verifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Convites de colaboradores emitidos pelo Admin (seção 6.1 do PRD).
export const invitations = pgTable(
  "invitations",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    token: text("token").notNull().unique(),
    invitedBy: uuid("invited_by").references(() => users.id, {
      onDelete: "set null",
    }),
    // Cargos que serão atribuídos ao aceitar o convite (snapshot).
    acceptedAt: timestamp("accepted_at"),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("invitations_email_idx").on(t.email)],
);

// Cargos que o convidado receberá ao aceitar (Admin escolhe ao convidar — §6.1).
export const invitationRoles = pgTable(
  "invitation_roles",
  {
    organizationId: organizationIdColumn(),
    invitationId: uuid("invitation_id")
      .notNull()
      .references(() => invitations.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
  },
  (t) => [tenantPolicy(), primaryKey({ columns: [t.invitationId, t.roleId] })],
);

// ---------------------------------------------------------------------------
// Cargos e Permissões (orientadas a dados — requisito não-funcional §9)
// ---------------------------------------------------------------------------

// Macro-setores da Oxford, para agrupar cargos e organizar dashboards.
export const sectorEnum = [
  "c_level",
  "operacoes",
  "comercial",
  "marketing",
  "financeiro",
] as const;

export const roles = pgTable(
  "roles",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    // Chave estável usada em código/seed (ex: "pm", "gestor_trafego").
    key: text("key").notNull().unique(),
    name: text("name").notNull(),
    description: text("description"),
    sector: text("sector").notNull(),
    // Cargos de sistema não podem ser removidos pelo Admin (só ter permissões ajustadas).
    isSystem: boolean("is_system").notNull().default(true),
    // Cargo desativado não concede acesso e some das telas de Admin (foco em
    // Operações: cargos de outros setores ficam desativados por enquanto).
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  // Expandir (2b): chave única por organização. A unicidade global de `key`
  // continua até o sub-PR 2e (contrair), para o código em produção durante o
  // deploy seguir funcionando.
  (t) => [tenantPolicy(), uniqueIndex("roles_org_key_idx").on(t.organizationId, t.key)],
);

// Catálogo fechado de permissões, organizado por módulo (seção 7 do PRD).
export const permissions = pgTable("permissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Chave no formato "modulo.acao" (ex: "tarefas.criar", "cliente.aprovar_interno").
  key: text("key").notNull().unique(),
  module: text("module").notNull(),
  description: text("description").notNull(),
});

// Colaborador pode acumular múltiplos cargos (seção 3.2). União das permissões.
export const userRoles = pgTable(
  "user_roles",
  {
    organizationId: organizationIdColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    assignedBy: uuid("assigned_by").references(() => users.id, {
      onDelete: "set null",
    }),
    assignedAt: timestamp("assigned_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), primaryKey({ columns: [t.userId, t.roleId] })],
);

// Ligação cargo → permissão, editável pelo Admin pela UI (sem deploy).
export const rolePermissions = pgTable(
  "role_permissions",
  {
    organizationId: organizationIdColumn(),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
  },
  (t) => [tenantPolicy(), primaryKey({ columns: [t.roleId, t.permissionId] })],
);

// ---------------------------------------------------------------------------
// Clientes (1 cliente = 1 projeto — decisão D6/D7)
// ---------------------------------------------------------------------------

/** Personalização do dashboard interno do cliente (chaves de lib/ads/kpis). */
export interface DashboardConfig {
  kpis?: string[];
  // Cada gráfico: { kpi, type, scope, by } (formato antigo: só a chave do KPI).
  charts?: unknown[];
}

export const clients = pgTable(
  "clients",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    company: text("company"),
    // Contatos em texto livre no MVP (nome/telefone/e-mail do cliente).
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    // PM responsável pela conta.
    pmId: uuid("pm_id").references(() => users.id, { onDelete: "set null" }),
    isActive: boolean("is_active").notNull().default(true),
    // KPIs e gráficos do dashboard INTERNO (definidos pelo PM). Nulo = padrão.
    // O portal do cliente nunca usa isto: PM e cliente veem os mesmos números.
    dashboardConfig: jsonb("dashboard_config").$type<DashboardConfig | null>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("clients_pm_idx").on(t.pmId)],
);

// Equipe vinculada ao cliente (além do PM): gestores de tráfego "elencados"
// só enxergam os dados dos clientes em que estão listados aqui.
export const clientMembers = pgTable(
  "client_members",
  {
    organizationId: organizationIdColumn(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addedBy: uuid("added_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    tenantPolicy(),
    primaryKey({ columns: [t.clientId, t.userId] }),
    index("client_members_user_idx").on(t.userId),
  ],
);

// Acessos do cliente ao Modo Cliente (portal). Login por magic link (D18).
export const clientUsers = pgTable(
  "client_users",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    // Link de acesso PERMANENTE ao portal (não expira; só deixa de valer ao ser
    // revogado ou quando o contato é desativado/excluído). O hash serve para
    // localizar o contato; a versão cifrada permite copiar o mesmo link depois.
    accessTokenHash: text("access_token_hash"),
    accessTokenCipher: text("access_token_cipher"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    tenantPolicy(),
    uniqueIndex("client_users_email_idx").on(t.clientId, t.email),
    uniqueIndex("client_users_access_token_idx").on(t.accessTokenHash),
  ],
);

// ---------------------------------------------------------------------------
// Tarefas (núcleo — método 5W2H). Ver seção 5 do PRD.
// ---------------------------------------------------------------------------

/**
 * Status da tarefa (decisão D2). Nem toda tarefa passa por aprovação de
 * cliente — o gate depende da flag `requerAprovacaoCliente`.
 *   a_fazer → em_execucao → [em_aprovacao_cliente → aprovada|reprovada] → concluida
 *   bloqueada: estado paralelo, acionado por SOS/impedimento.
 */
export const TASK_STATUS = [
  "a_fazer",
  "em_execucao",
  "em_aprovacao_cliente",
  "aprovada",
  "reprovada",
  "concluida",
  "bloqueada",
  // Parada por pendência do cliente (acesso, material, aprovação de fora do
  // sistema). O tempo nesse status não conta como atraso da Oxford.
  "aguardando_cliente",
] as const;
export type TaskStatus = (typeof TASK_STATUS)[number];

// Áreas/filas de trabalho (o eixo do operador). Um projeto de cliente cruza
// várias áreas (decisão D7).
export const TASK_AREA = [
  "trafego",
  "design",
  "edicao",
  "copy",
  "landing_page",
  "ia",
  "geral",
] as const;
export type TaskArea = (typeof TASK_AREA)[number];

// Recorrência no campo When (decisão D6). Instâncias atrasadas acumulam.
export const RECURRENCE = [
  "nenhuma",
  "diaria",
  "semanal",
  "quinzenal",
  "mensal",
] as const;
export type Recurrence = (typeof RECURRENCE)[number];

export const tasks = pgTable(
  "tasks",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),

    // What — o quê
    title: text("title").notNull(),
    description: text("description"),

    // Why — por quê
    objective: text("objective"),

    // Who — quem (responsável + criador registrado automaticamente)
    assigneeId: uuid("assignee_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    // Responsável pode ser um agente de IA (nunca junto com uma pessoa). O agente executa
    // a tarefa na data de início; `agentStartedAt` marca que a execução já foi reivindicada.
    assigneeAgentId: uuid("assignee_agent_id").references(() => aiAgents.id, {
      onDelete: "set null",
    }),
    agentStartedAt: timestamp("agent_started_at"),

    // Where — onde (cliente/projeto + área + plataforma)
    clientId: uuid("client_id").references(() => clients.id, {
      onDelete: "set null",
    }),
    area: text("area").notNull().default("geral"),
    platform: text("platform"),

    // When — quando (início + prazo + recorrência). O início alimenta o Gantt.
    startDate: timestamp("start_date"),
    dueDate: timestamp("due_date"),
    recurrence: text("recurrence").notNull().default("nenhuma"),
    // Liga instâncias geradas à tarefa-modelo recorrente.
    recurrenceParentId: uuid("recurrence_parent_id"),

    // How — como (briefing de execução)
    briefing: text("briefing"),

    // How much — quanto (verba opcional; financeiro pleno fora do MVP)
    budget: text("budget"),

    // Estado
    status: text("status").notNull().default("a_fazer"),
    requiresClientApproval: boolean("requires_client_approval")
      .notNull()
      .default(false),

    // Subtarefas — 1 nível (decisão D1)
    parentTaskId: uuid("parent_task_id"),

    completedAt: timestamp("completed_at"),
    // Desde quando está "aguardando_cliente": ao sair, o prazo anda o mesmo tanto.
    waitingSince: timestamp("waiting_since"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    tenantPolicy(),
    index("tasks_assignee_idx").on(t.assigneeId),
    index("tasks_assignee_agent_idx").on(t.assigneeAgentId),
    index("tasks_client_idx").on(t.clientId),
    index("tasks_status_idx").on(t.status),
    index("tasks_parent_idx").on(t.parentTaskId),
    // Uma ocorrência por prazo em cada série recorrente: impede duplicatas se
    // o motor de recorrência rodar em paralelo.
    uniqueIndex("tasks_recurrence_occurrence_uniq")
      .on(t.recurrenceParentId, t.dueDate)
      .where(sql`${t.recurrenceParentId} is not null`),
  ],
);

// Links de mídia/referência (Google Drive etc. — decisão D5). Sem storage próprio.
export const taskLinks = pgTable(
  "task_links",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    title: text("title"),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("task_links_task_idx").on(t.taskId)],
);

// Trilha de atividade por tarefa (auditoria — decisão D13).
export const taskActivity = pgTable(
  "task_activity",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    // Ex: "criou", "mudou_status", "atribuiu", "adicionou_link", "comentou".
    action: text("action").notNull(),
    // Detalhe legível (ex: "de A Fazer para Em Execução").
    detail: text("detail"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("task_activity_task_idx").on(t.taskId)],
);

// ---------------------------------------------------------------------------
// Head — SOS e auditoria de qualidade (seção 5.4 do PRD)
// ---------------------------------------------------------------------------

export const SOS_STATUS = ["aberto", "resolvido"] as const;
export type SosStatus = (typeof SOS_STATUS)[number];

// Pedido de ajuda técnica de um operador a um Head, dentro de uma tarefa.
export const sosRequests = pgTable(
  "sos_requests",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    requesterId: uuid("requester_id").references(() => users.id, {
      onDelete: "set null",
    }),
    // Área da tarefa no momento do pedido (roteia ao Head da área).
    area: text("area").notNull(),
    // Tema do travamento — alimenta a trilha de treinamento.
    theme: text("theme").notNull(),
    description: text("description"),
    status: text("status").notNull().default("aberto"),
    resolvedBy: uuid("resolved_by").references(() => users.id, {
      onDelete: "set null",
    }),
    resolution: text("resolution"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at"),
  },
  (t) => [
    tenantPolicy(),
    index("sos_task_idx").on(t.taskId),
    index("sos_area_status_idx").on(t.area, t.status),
  ],
);

export const QUALITY_RATING = ["bom", "regular", "ruim"] as const;
export type QualityRating = (typeof QUALITY_RATING)[number];

// Auditoria por amostragem feita pelo Head (qualidade, não prazo).
export const qualityAudits = pgTable(
  "quality_audits",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    auditorId: uuid("auditor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    rating: text("rating").notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("audits_task_idx").on(t.taskId)],
);

// ---------------------------------------------------------------------------
// Modo Cliente — entregáveis, aprovações e log imutável (seção 4 do PRD)
// ---------------------------------------------------------------------------

export const DELIVERABLE_STATUS = [
  "rascunho",
  "pendente",
  "aprovado",
  "reprovado",
] as const;
export type DeliverableStatus = (typeof DELIVERABLE_STATUS)[number];

// O cliente aprova ENTREGÁVEIS (não a tarefa 5W2H interna — decisão D3/D4).
// Título/descrição são voltados ao cliente; ele nunca vê o processo interno.
export const deliverables = pgTable(
  "deliverables",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    // Tarefa de origem (opcional — pode nascer de uma tarefa da equipe).
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status").notNull().default("rascunho"),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    sentAt: timestamp("sent_at"),
    decidedAt: timestamp("decided_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    tenantPolicy(),
    index("deliverables_client_idx").on(t.clientId),
    index("deliverables_status_idx").on(t.status),
  ],
);

// Links do Google Drive com os criativos (decisão D5 — sem storage próprio).
export const deliverableLinks = pgTable(
  "deliverable_links",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    deliverableId: uuid("deliverable_id")
      .notNull()
      .references(() => deliverables.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    title: text("title"),
  },
  (t) => [tenantPolicy(), index("deliverable_links_idx").on(t.deliverableId)],
);

/**
 * Log IMUTÁVEL de decisões (requisito não-funcional §9). A imutabilidade é
 * garantida no banco por um trigger que bloqueia UPDATE/DELETE (ver migração),
 * não apenas na aplicação — nem o Admin consegue editar/apagar.
 */
export const approvalLog = pgTable(
  "approval_log",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    deliverableId: uuid("deliverable_id")
      .notNull()
      .references(() => deliverables.id, { onDelete: "restrict" }),
    // "aprovado" | "reprovado"
    decision: text("decision").notNull(),
    comment: text("comment"),
    // Quem decidiu (snapshot do nome, além da fk, para preservar o histórico).
    decidedByClientUserId: uuid("decided_by_client_user_id").references(
      () => clientUsers.id,
      { onDelete: "set null" },
    ),
    decidedByName: text("decided_by_name"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("approval_log_deliverable_idx").on(t.deliverableId)],
);

// Magic link de acesso do cliente ao portal (login sem senha — decisão D18).
export const clientMagicLinks = pgTable(
  "client_magic_links",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    clientUserId: uuid("client_user_id")
      .notNull()
      .references(() => clientUsers.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("client_magic_links_user_idx").on(t.clientUserId)],
);

// Sessão do cliente no portal (isolada da sessão de colaborador).
export const clientSessions = pgTable("client_sessions", {
  organizationId: organizationIdColumn(),
  id: uuid("id").primaryKey().defaultRandom(),
  clientUserId: uuid("client_user_id")
    .notNull()
    .references(() => clientUsers.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, () => [tenantPolicy()]);

// ---------------------------------------------------------------------------
// Chamados do portal do cliente (pedidos à Oxford, respondidos pelo PM)
// ---------------------------------------------------------------------------

export const TICKET_STATUS = ["aberto", "respondido", "encerrado"] as const;
export type TicketStatus = (typeof TICKET_STATUS)[number];

export const TICKET_CATEGORY = [
  "campanhas",
  "criativos",
  "relatorios",
  "acessos",
  "outro",
] as const;
export type TicketCategory = (typeof TICKET_CATEGORY)[number];

// Prazo de resposta: 24 horas úteis (ver lib/business-hours). `slaStage` guarda
// o último aviso enviado ao PM: 0 nenhum, 1 faltam 12h, 2 faltam 3h,
// 3 faltam 15min, 4 prazo encerrado.
export const supportTickets = pgTable(
  "support_tickets",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    openedByClientUserId: uuid("opened_by_client_user_id").references(
      () => clientUsers.id,
      { onDelete: "set null" },
    ),
    openedByName: text("opened_by_name").notNull(),
    subject: text("subject").notNull(),
    category: text("category").notNull().default("outro"),
    status: text("status").notNull().default("aberto"),
    dueAt: timestamp("due_at").notNull(),
    slaStage: integer("sla_stage").notNull().default(0),
    firstResponseAt: timestamp("first_response_at"),
    closedAt: timestamp("closed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    tenantPolicy(),
    index("support_tickets_client_idx").on(t.clientId),
    index("support_tickets_status_due_idx").on(t.status, t.dueAt),
  ],
);

export const ticketMessages = pgTable(
  "ticket_messages",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    // "cliente" | "equipe"
    authorType: text("author_type").notNull(),
    clientUserId: uuid("client_user_id").references(() => clientUsers.id, {
      onDelete: "set null",
    }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    authorName: text("author_name").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("ticket_messages_ticket_idx").on(t.ticketId)],
);

// Notificações in-app dos colaboradores (a plataforma não envia e-mail — D20).
export const notifications = pgTable(
  "notifications",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    href: text("href"),
    readAt: timestamp("read_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("notifications_user_idx").on(t.userId, t.readAt)],
);

// ---------------------------------------------------------------------------
// Chat interno (um grupo por cliente; participa quem tem acesso ao cliente)
// ---------------------------------------------------------------------------

export const chatMessages = pgTable(
  "chat_messages",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    // Snapshot do nome: a mensagem continua legível se o colaborador for excluído.
    authorName: text("author_name").notNull(),
    // Preenchido só pelo executor dos agentes (nunca pelo usuário): é o que faz a
    // mensagem aparecer com o selo "Agente". Sem FK de propósito: se o agente for
    // excluído, a mensagem continua marcada como de agente (com avatar genérico).
    agentId: uuid("agent_id"),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    // Apagar é lógico: a conversa mostra "mensagem apagada", sem buraco.
    deletedAt: timestamp("deleted_at"),
  },
  (t) => [tenantPolicy(), index("chat_messages_client_idx").on(t.clientId, t.createdAt)],
);

// Até onde cada pessoa leu o chat de cada cliente (base das não lidas).
export const chatReads = pgTable(
  "chat_reads",
  {
    organizationId: organizationIdColumn(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastReadAt: timestamp("last_read_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), primaryKey({ columns: [t.clientId, t.userId] })],
);

// ---------------------------------------------------------------------------
// Métricas personalizadas do dashboard (fórmulas sobre KPIs e eventos).
// Valem para todos os clientes; cada cliente escolhe quais exibir.
// ---------------------------------------------------------------------------

export const customMetrics = pgTable("custom_metrics", {
  organizationId: organizationIdColumn(),
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** Ex: "{ev:std.landing_page_view} / {clicks}" — ver lib/ads/formula.ts. */
  formula: text("formula").notNull(),
  /** number | percent | currency | ratio */
  format: text("format").notNull().default("number"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, () => [tenantPolicy()]);

// ---------------------------------------------------------------------------
// Onboarding de clientes: modelo de etapas (editável pelo admin) que vira
// tarefas reais quando o onboarding de um cliente é iniciado.
// ---------------------------------------------------------------------------

export const ONBOARDING_PHASE = [
  "kickoff",
  "acessos",
  "diagnostico",
  "estrategia",
  "partida",
  "encerramento",
] as const;
export type OnboardingPhase = (typeof ONBOARDING_PHASE)[number];

/** Cargo responsável pela etapa (resolvido pela Equipe do cliente). */
export const ONBOARDING_ROLE = ["cs", "pm", "gestor_trafego"] as const;
export type OnboardingRole = (typeof ONBOARDING_ROLE)[number];

export const onboardingTemplateSteps = pgTable(
  "onboarding_template_steps",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    /** Como fazer (equipe interna). Vira o briefing da tarefa. */
    instructions: text("instructions"),
    phase: text("phase").notNull().default("kickoff"),
    responsibleRole: text("responsible_role").notNull().default("pm"),
    area: text("area").notNull().default("geral"),
    /** Prazo: D0 + N dias úteis. */
    offsetDays: integer("offset_days").notNull().default(0),
    /** Etapas do modelo que precisam estar concluídas antes desta. */
    dependsOn: uuid("depends_on").array().notNull().default(sql`'{}'::uuid[]`),
    /** Aparece no portal do cliente (só acompanhamento). */
    clientVisible: boolean("client_visible").notNull().default(false),
    /** Depende de uma ação do cliente ("O que precisamos de você"). */
    requiresClientAction: boolean("requires_client_action").notNull().default(false),
    clientInstructions: text("client_instructions"),
    position: integer("position").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("onboarding_template_steps_position_idx").on(t.position)],
);

export const ONBOARDING_STATUS = ["em_andamento", "concluido"] as const;
export type OnboardingStatus = (typeof ONBOARDING_STATUS)[number];

/** Um onboarding por cliente. As etapas são uma cópia do modelo no início. */
export const clientOnboardings = pgTable("client_onboardings", {
  organizationId: organizationIdColumn(),
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id")
    .notNull()
    .unique()
    .references(() => clients.id, { onDelete: "cascade" }),
  /** D0: início do trabalho da Oxford com o cliente. */
  startDate: timestamp("start_date").notNull(),
  status: text("status").notNull().default("em_andamento"),
  completedAt: timestamp("completed_at"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, () => [tenantPolicy()]);

export const clientOnboardingSteps = pgTable(
  "client_onboarding_steps",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    onboardingId: uuid("onboarding_id")
      .notNull()
      .references(() => clientOnboardings.id, { onDelete: "cascade" }),
    /** Tarefa gerada. Nula = tarefa excluída (a etapa sai da contagem). */
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    phase: text("phase").notNull(),
    responsibleRole: text("responsible_role").notNull(),
    position: integer("position").notNull().default(0),
    /** Ids de client_onboarding_steps que precisam estar concluídas antes. */
    dependsOn: uuid("depends_on").array().notNull().default(sql`'{}'::uuid[]`),
    clientVisible: boolean("client_visible").notNull().default(false),
    requiresClientAction: boolean("requires_client_action").notNull().default(false),
    clientInstructions: text("client_instructions"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    tenantPolicy(),
    index("client_onboarding_steps_onboarding_idx").on(t.onboardingId),
    uniqueIndex("client_onboarding_steps_task_idx").on(t.taskId),
  ],
);

// ---------------------------------------------------------------------------
// Integrações de performance (Meta/Google Ads — seção 8 do PRD)
// ---------------------------------------------------------------------------

export const AD_PLATFORM = ["meta_ads", "google_ads"] as const;
export type AdPlatform = (typeof AD_PLATFORM)[number];

export const INTEGRATION_STATUS = ["ativa", "pausada", "erro"] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUS)[number];

// Configuração de API por cliente/plataforma. O app é somente-leitura (§8):
// nunca escreve nas plataformas. Credenciais ficam CIFRADAS (AES-256-GCM).
export const clientIntegrations = pgTable(
  "client_integrations",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    // Id da conta de anúncios na plataforma (ex: act_123 / customerId).
    externalAccountId: text("external_account_id").notNull(),
    // Credencial de acesso cifrada (token/refresh). Nunca em texto puro.
    credentialCipher: text("credential_cipher"),
    status: text("status").notNull().default("ativa"),
    // Diagnóstico do último sync (erro legível, se houver).
    lastError: text("last_error"),
    lastSyncedAt: timestamp("last_synced_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    tenantPolicy(),
    // Um cliente pode ter várias contas da mesma plataforma (uma por ID).
    uniqueIndex("client_integration_uniq").on(
      t.clientId,
      t.platform,
      t.externalAccountId,
    ),
    index("client_integrations_client_idx").on(t.clientId),
  ],
);

/**
 * Credencial de nível Oxford por plataforma (uma por plataforma). É o acesso
 * padrão usado para todas as contas de clientes: na Meta, o token do Usuário
 * do Sistema do Business Manager da Oxford; no Google, o refresh token OAuth
 * da conta de administrador (MCC). A credencial própria de uma integração,
 * se houver, tem prioridade. Sempre CIFRADA.
 */
export const platformCredentials = pgTable(
  "platform_credentials",
  {
    organizationId: organizationIdColumn(),
    platform: text("platform").primaryKey(),
    credentialCipher: text("credential_cipher").notNull(),
    // Identificação legível da conta conectada (ex: nome do usuário/MCC).
    accountLabel: text("account_label"),
    updatedBy: uuid("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  // Expandir (2b): uma credencial por plataforma POR organização. A chave
  // primária só em `platform` sai no sub-PR 2e (contrair).
  (t) => [tenantPolicy(), uniqueIndex("platform_credentials_org_platform_idx").on(t.organizationId, t.platform)],
);

/**
 * Snapshot de métricas coletadas (cache — requisito §9). O dashboard sempre
 * serve o último snapshot + "atualizado em", nunca quebra se a API externa
 * falhar. `payload` guarda os totais + o detalhe por campanha.
 */
export const metricSnapshots = pgTable(
  "metric_snapshots",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    // Conta de anúncios de origem (null = snapshots antigos, anteriores às
    // múltiplas contas por plataforma).
    integrationId: uuid("integration_id").references(() => clientIntegrations.id, {
      onDelete: "cascade",
    }),
    // Período coberto (ex: "last_30d", "last_7d").
    period: text("period").notNull(),
    payload: jsonb("payload").notNull(),
    collectedAt: timestamp("collected_at").notNull().defaultNow(),
  },
  (t) => [
    tenantPolicy(),
    index("metric_snapshots_lookup_idx").on(t.clientId, t.platform, t.period),
    index("metric_snapshots_integration_idx").on(t.integrationId, t.period),
    index("metric_snapshots_collected_idx").on(t.collectedAt),
  ],
);

// ---------------------------------------------------------------------------
// Agentes de IA (PRD §12). Módulo isolado: não toca nas integrações atuais.
// ---------------------------------------------------------------------------

export const AI_PROVIDER = ["anthropic", "openai"] as const;
export type AiProviderKind = (typeof AI_PROVIDER)[number];

// Chave de API de um provedor de IA, cadastrada pelo próprio usuário. Sempre CIFRADA.
export const aiProviders = pgTable(
  "ai_providers",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    // Nome livre para identificar a chave (ex: "Anthropic — conta Oxford").
    label: text("label").notNull(),
    apiKeyCipher: text("api_key_cipher").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("ai_providers_owner_idx").on(t.ownerId)],
);

/**
 * Agente de IA, pessoal do PM dono. `allowedActions` e `limits` já ficam
 * gravados, mas só passam a valer quando as ferramentas existirem (fases 2/3).
 */
export const aiAgents = pgTable(
  "ai_agents",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    instructions: text("instructions").notNull(),
    personality: text("personality"),
    // Sem chave, o agente fica cadastrado mas não executa.
    providerId: uuid("provider_id").references(() => aiProviders.id, {
      onDelete: "set null",
    }),
    model: text("model").notNull(),
    allowedActions: text("allowed_actions").array().notNull().default(sql`'{}'::text[]`),
    // Ferramentas habilitadas (chaves de lib/agents/tools/catalog.ts). Vazio = só conversa.
    tools: text("tools").array().notNull().default(sql`'{}'::text[]`),
    limits: jsonb("limits").notNull().default(sql`'{}'::jsonb`),
    // Identidade visual: semente do avatar SVG e chave da cor (ver lib/agents/appearance.ts).
    // Nulos em agentes antigos: o app deriva os dois a partir do id.
    avatarSeed: text("avatar_seed"),
    color: text("color"),
    // Pode ser chamado com @ nos chats da equipe dos clientes em que o dono participa.
    teamChat: boolean("team_chat").notNull().default(true),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("ai_agents_owner_idx").on(t.ownerId)],
);

// "chat" = chat privado do PM ou chamada @agente no chat da equipe (esta tem `clientId`).
export const AGENT_RUN_ORIGIN = ["teste", "tarefa", "chat", "agendada"] as const;
export type AgentRunOrigin = (typeof AGENT_RUN_ORIGIN)[number];
export const AGENT_RUN_STATUS = ["executando", "concluida", "erro"] as const;
export type AgentRunStatus = (typeof AGENT_RUN_STATUS)[number];

export const SCHEDULE_KIND = ["recorrente", "uma_vez"] as const;
export type ScheduleKind = (typeof SCHEDULE_KIND)[number];

/**
 * Tarefa agendada de um agente (como as tarefas agendadas do Claude): a cada
 * disparo o agente recebe `prompt` e a resposta vai para o log, e (opcional)
 * para uma notificação do dono e/ou o chat interno de um cliente.
 * `nextRunAt` é o que o agendador consulta; null = não há próxima execução.
 */
export const agentSchedules = pgTable(
  "agent_schedules",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => aiAgents.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prompt: text("prompt").notNull(),
    kind: text("kind").notNull().default("recorrente"),
    // Cron de 5 campos (minuto hora dia mês dia-da-semana), no fuso `timezone`.
    cron: text("cron"),
    // Disparo único (kind = uma_vez).
    runAt: timestamp("run_at"),
    timezone: text("timezone").notNull().default("America/Sao_Paulo"),
    enabled: boolean("enabled").notNull().default(true),
    nextRunAt: timestamp("next_run_at"),
    lastRunAt: timestamp("last_run_at"),
    // Entrega do resultado (o log do agente é sempre gravado).
    notifyOwner: boolean("notify_owner").notNull().default(true),
    chatClientId: uuid("chat_client_id").references(() => clients.id, { onDelete: "set null" }),
    // Reservado: permitir ações de escrita nas plataformas (vale quando as ferramentas existirem).
    allowActions: boolean("allow_actions").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    tenantPolicy(),
    index("agent_schedules_agent_idx").on(t.agentId),
    index("agent_schedules_due_idx").on(t.enabled, t.nextRunAt),
  ],
);

// Log de execuções do agente (PRD §12.6): o que fez, quando, quem acionou, resultado.
export const agentRuns = pgTable(
  "agent_runs",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => aiAgents.id, { onDelete: "cascade" }),
    triggeredBy: uuid("triggered_by").references(() => users.id, {
      onDelete: "set null",
    }),
    // Agendamento que originou a execução (origem "agendada").
    scheduleId: uuid("schedule_id").references(() => agentSchedules.id, { onDelete: "set null" }),
    // Chat do cliente onde o agente foi chamado (alimenta o indicador "digitando…").
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
    origin: text("origin").notNull(),
    status: text("status").notNull().default("executando"),
    // Snapshot do provedor/modelo usados (o agente pode mudar depois).
    provider: text("provider"),
    model: text("model"),
    input: text("input"),
    output: text("output"),
    error: text("error"),
    tokensIn: integer("tokens_in"),
    tokensOut: integer("tokens_out"),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [tenantPolicy(), index("agent_runs_agent_idx").on(t.agentId, t.startedAt)],
);

// Chat privado do PM com cada um dos seus agentes (a aba "Testar" é um sandbox à parte).
// Uma conversa por agente; só o dono vê. author: "usuario" | "agente".
export const agentChatMessages = pgTable(
  "agent_chat_messages",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => aiAgents.id, { onDelete: "cascade" }),
    author: text("author").notNull(),
    body: text("body").notNull(),
    runId: uuid("run_id").references(() => agentRuns.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("agent_chat_messages_agent_idx").on(t.agentId, t.createdAt)],
);

// Conversa da aba "Testar" (sem ferramentas). author: "usuario" | "agente".
export const agentTestMessages = pgTable(
  "agent_test_messages",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => aiAgents.id, { onDelete: "cascade" }),
    author: text("author").notNull(),
    body: text("body").notNull(),
    runId: uuid("run_id").references(() => agentRuns.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("agent_test_messages_agent_idx").on(t.agentId, t.createdAt)],
);

// ---------------------------------------------------------------------------
// Etapa 2: clientes do agente, documentos, memória e passos de ferramenta
// ---------------------------------------------------------------------------

// Vínculo explícito agente × cliente: o agente só atua (ferramentas) nos clientes vinculados.
export const agentClients = pgTable(
  "agent_clients",
  {
    organizationId: organizationIdColumn(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => aiAgents.id, { onDelete: "cascade" }),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    tenantPolicy(),
    primaryKey({ columns: [t.agentId, t.clientId] }),
    index("agent_clients_client_idx").on(t.clientId),
  ],
);

/**
 * Documentos de um cliente (markdown, JSON, CSV...), escritos por pessoas ou por agentes.
 * É o "quadro compartilhado" entre agentes: um grava, outro lê. `diretrizes.md` é o
 * documento publicado das diretrizes estratégicas (só pessoas gravam); agentes propõem
 * mudanças em `diretrizes.rascunho.md`, que o PM publica.
 */
export const clientDocuments = pgTable(
  "client_documents",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    content: text("content").notNull().default(""),
    // Incrementa a cada gravação; serve de trava otimista contra edição concorrente.
    version: integer("version").notNull().default(1),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedByAgentId: uuid("updated_by_agent_id").references(() => aiAgents.id, { onDelete: "set null" }),
    // Nome de quem gravou por último (continua legível se a pessoa ou o agente for excluído).
    updatedByName: text("updated_by_name").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), uniqueIndex("client_documents_path_uniq").on(t.clientId, t.path)],
);

// Histórico de versões (só acrescenta): permite ver quem mudou o quê e voltar atrás.
export const clientDocumentVersions = pgTable(
  "client_document_versions",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => clientDocuments.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    content: text("content").notNull(),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    authorAgentId: uuid("author_agent_id").references(() => aiAgents.id, { onDelete: "set null" }),
    authorName: text("author_name").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), uniqueIndex("client_document_versions_uniq").on(t.documentId, t.version)],
);

// Memória própria de cada agente: carregada no contexto a cada execução, atualizada por ele ou pelo dono.
export const agentMemories = pgTable("agent_memories", {
  organizationId: organizationIdColumn(),
  agentId: uuid("agent_id")
    .primaryKey()
    .references(() => aiAgents.id, { onDelete: "cascade" }),
  content: text("content").notNull().default(""),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, () => [tenantPolicy()]);

// Cada chamada de ferramenta feita numa execução (auditoria, e base do supervisor).
export const agentRunSteps = pgTable(
  "agent_run_steps",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentRuns.id, { onDelete: "cascade" }),
    idx: integer("idx").notNull(),
    tool: text("tool").notNull(),
    // Entrada e saída truncadas: o log não guarda documentos inteiros.
    input: text("input"),
    output: text("output"),
    ok: boolean("ok").notNull(),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [tenantPolicy(), index("agent_run_steps_run_idx").on(t.runId, t.idx)],
);

// ---------------------------------------------------------------------------
// Relations
// ---------------------------------------------------------------------------

export const usersRelations = relations(users, ({ many }) => ({
  userRoles: many(userRoles),
  managedClients: many(clients),
  assignedTasks: many(tasks),
}));

export const rolesRelations = relations(roles, ({ many }) => ({
  userRoles: many(userRoles),
  rolePermissions: many(rolePermissions),
}));

export const invitationsRelations = relations(invitations, ({ many }) => ({
  invitationRoles: many(invitationRoles),
}));

export const invitationRolesRelations = relations(
  invitationRoles,
  ({ one }) => ({
    invitation: one(invitations, {
      fields: [invitationRoles.invitationId],
      references: [invitations.id],
    }),
    role: one(roles, {
      fields: [invitationRoles.roleId],
      references: [roles.id],
    }),
  }),
);

export const permissionsRelations = relations(permissions, ({ many }) => ({
  rolePermissions: many(rolePermissions),
}));

export const userRolesRelations = relations(userRoles, ({ one }) => ({
  user: one(users, { fields: [userRoles.userId], references: [users.id] }),
  role: one(roles, { fields: [userRoles.roleId], references: [roles.id] }),
}));

export const rolePermissionsRelations = relations(
  rolePermissions,
  ({ one }) => ({
    role: one(roles, {
      fields: [rolePermissions.roleId],
      references: [roles.id],
    }),
    permission: one(permissions, {
      fields: [rolePermissions.permissionId],
      references: [permissions.id],
    }),
  }),
);

export const clientsRelations = relations(clients, ({ one, many }) => ({
  pm: one(users, { fields: [clients.pmId], references: [users.id] }),
  clientUsers: many(clientUsers),
}));

export const clientUsersRelations = relations(clientUsers, ({ one }) => ({
  client: one(clients, {
    fields: [clientUsers.clientId],
    references: [clients.id],
  }),
}));

export const tasksRelations = relations(tasks, ({ one, many }) => ({
  assignee: one(users, {
    fields: [tasks.assigneeId],
    references: [users.id],
  }),
  creator: one(users, {
    fields: [tasks.createdBy],
    references: [users.id],
  }),
  client: one(clients, {
    fields: [tasks.clientId],
    references: [clients.id],
  }),
  parent: one(tasks, {
    fields: [tasks.parentTaskId],
    references: [tasks.id],
    relationName: "subtasks",
  }),
  subtasks: many(tasks, { relationName: "subtasks" }),
  links: many(taskLinks),
  activity: many(taskActivity),
}));

export const taskLinksRelations = relations(taskLinks, ({ one }) => ({
  task: one(tasks, { fields: [taskLinks.taskId], references: [tasks.id] }),
}));

export const taskActivityRelations = relations(taskActivity, ({ one }) => ({
  task: one(tasks, { fields: [taskActivity.taskId], references: [tasks.id] }),
  user: one(users, { fields: [taskActivity.userId], references: [users.id] }),
}));

export const sosRequestsRelations = relations(sosRequests, ({ one }) => ({
  task: one(tasks, { fields: [sosRequests.taskId], references: [tasks.id] }),
  requester: one(users, {
    fields: [sosRequests.requesterId],
    references: [users.id],
  }),
}));

export const qualityAuditsRelations = relations(qualityAudits, ({ one }) => ({
  task: one(tasks, { fields: [qualityAudits.taskId], references: [tasks.id] }),
  auditor: one(users, {
    fields: [qualityAudits.auditorId],
    references: [users.id],
  }),
}));

export const deliverablesRelations = relations(
  deliverables,
  ({ one, many }) => ({
    client: one(clients, {
      fields: [deliverables.clientId],
      references: [clients.id],
    }),
    task: one(tasks, {
      fields: [deliverables.taskId],
      references: [tasks.id],
    }),
    links: many(deliverableLinks),
    log: many(approvalLog),
  }),
);

export const deliverableLinksRelations = relations(
  deliverableLinks,
  ({ one }) => ({
    deliverable: one(deliverables, {
      fields: [deliverableLinks.deliverableId],
      references: [deliverables.id],
    }),
  }),
);

export const approvalLogRelations = relations(approvalLog, ({ one }) => ({
  deliverable: one(deliverables, {
    fields: [approvalLog.deliverableId],
    references: [deliverables.id],
  }),
  clientUser: one(clientUsers, {
    fields: [approvalLog.decidedByClientUserId],
    references: [clientUsers.id],
  }),
}));

export const clientIntegrationsRelations = relations(
  clientIntegrations,
  ({ one }) => ({
    client: one(clients, {
      fields: [clientIntegrations.clientId],
      references: [clients.id],
    }),
  }),
);

export const metricSnapshotsRelations = relations(
  metricSnapshots,
  ({ one }) => ({
    client: one(clients, {
      fields: [metricSnapshots.clientId],
      references: [clients.id],
    }),
  }),
);

// ---------------------------------------------------------------------------
// Etapa 4: ações dos agentes nas plataformas de anúncio (log imutável, PRD §12.3)
// ---------------------------------------------------------------------------

export const AGENT_ACTION_STATUS = ["pendente", "executada", "simulada", "recusada", "erro"] as const;
export type AgentActionStatus = (typeof AGENT_ACTION_STATUS)[number];

/**
 * Só acrescenta: gatilhos no banco (migração 0023) bloqueiam UPDATE, DELETE e TRUNCATE.
 * Por isso NÃO há chaves estrangeiras: excluir um agente, execução ou cliente não pode
 * alterar nem apagar o log. Os nomes ficam copiados para continuarem legíveis.
 * Desfazer = nova linha com `undoOfId` apontando para a original.
 */
export const agentActionLog = pgTable(
  "agent_action_log",
  {
    organizationId: organizationIdColumn(),
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    agentId: uuid("agent_id").notNull(),
    agentName: text("agent_name").notNull(),
    runId: uuid("run_id"),
    // "chat" (privado), "agendada", ou "desfazer" (feito pelo PM na interface).
    origin: text("origin").notNull(),
    // Dono do agente (quem pode desfazer, mesmo se o agente for excluído depois).
    ownerUserId: uuid("owner_user_id").notNull(),
    triggeredByUserId: uuid("triggered_by_user_id"),
    triggeredByName: text("triggered_by_name"),
    clientId: uuid("client_id").notNull(),
    clientName: text("client_name").notNull(),
    platform: text("platform").notNull(),
    accountId: text("account_id").notNull(),
    // campaign | adset | ad | budget (Google: orçamento da campanha)
    objectType: text("object_type").notNull(),
    objectId: text("object_id").notNull(),
    objectName: text("object_name"),
    // pausar | ativar | orcamento
    action: text("action").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    // Justificativa dada pelo agente (obrigatória para agir).
    reason: text("reason"),
    status: text("status").notNull(),
    error: text("error"),
    // Linha original que esta ação desfaz (só em origem "desfazer").
    undoOfId: uuid("undo_of_id"),
  },
  (t) => [
    tenantPolicy(),
    index("agent_action_log_agent_idx").on(t.agentId, t.createdAt),
    index("agent_action_log_client_idx").on(t.clientId, t.createdAt),
    index("agent_action_log_undo_idx").on(t.undoOfId),
    index("agent_action_log_object_idx").on(t.platform, t.accountId, t.objectId, t.createdAt),
  ],
);
