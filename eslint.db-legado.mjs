/**
 * Arquivos que ainda importam `db` direto de "@/db" (acesso sem organização).
 *
 * Fase 2 (multi-tenant): cada sub-PR de refatoração troca esse acesso por
 * `withTenant` (lib/db/tenant.ts) ou `systemDb` (lib/db/system.ts) e REMOVE o
 * arquivo desta lista. Arquivo novo não entra aqui: a regra do ESLint barra.
 * Meta: lista vazia antes do sub-PR 2c (RLS).
 */
// Colchetes de rotas dinâmicas ([id]) escapados: a lista é lida como glob.
export const DB_LEGADO = [
  "src/app/(cliente)/portal/actions.ts",
  "src/app/(cliente)/portal/desempenho/page.tsx",
  "src/app/(interno)/admin/cargos/actions.ts",
  "src/app/(interno)/admin/cargos/page.tsx",
  "src/app/(interno)/admin/usuarios/actions.ts",
  "src/app/(interno)/admin/usuarios/page.tsx",
  "src/app/(interno)/chat/\\[clientId\\]/page.tsx",
  "src/app/(interno)/clientes/\\[id\\]/documentos/page.tsx",
  "src/app/(interno)/clientes/\\[id\\]/integration-actions.ts",
  "src/app/(interno)/clientes/\\[id\\]/onboarding/page.tsx",
  "src/app/(interno)/head/actions.ts",
  "src/lib/ads/credentials.ts",
  "src/lib/agents/actions/executor.ts",
  "src/lib/agents/actions/log-service.ts",
  "src/lib/agents/agent-service.ts",
  "src/lib/agents/conversation-service.ts",
  "src/lib/agents/document-service.ts",
  "src/lib/agents/memory-service.ts",
  "src/lib/agents/provider-service.ts",
  "src/lib/agents/run-service.ts",
  "src/lib/agents/schedule-runner.ts",
  "src/lib/agents/schedule-service.ts",
  "src/lib/agents/task-assign.ts",
  "src/lib/agents/task-runner.ts",
  "src/lib/agents/team-chat-service.ts",
  "src/lib/agents/tools/registry.ts",
  "src/lib/auth.ts",
  "src/lib/chat-service.ts",
  "src/lib/client-auth.ts",
  "src/lib/custom-metrics.ts",
  "src/lib/deliverable-service.ts",
  "src/lib/head-service.ts",
  "src/lib/health-service.ts",
  "src/lib/invitations.ts",
  "src/lib/metrics-service.ts",
  "src/lib/notification-service.ts",
  "src/lib/onboarding-service.ts",
  "src/lib/sales-service.ts",
  "src/lib/session.ts",
  "src/lib/shopify/store.ts",
  "src/lib/ticket-service.ts",
  "src/lib/users.ts",
];
