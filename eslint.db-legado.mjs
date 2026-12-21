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
];
