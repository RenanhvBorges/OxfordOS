import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { tenantDb } from "@/lib/tenant-context";
import { clients, users, clientUsers } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getCurrentUser, can } from "@/lib/session";
import { agentsEnabled } from "@/lib/agents/access";
import { canAccessClient } from "@/lib/scope";
import { listTasksByClient } from "@/lib/task-service";
import { getClientIntegrations, buildPerformanceBlocks } from "@/lib/metrics-service";
import { PortalContacts } from "./portal-contacts";
import { IntegrationsPanel } from "./integrations-panel";
import { TeamPanel } from "./team-panel";
import { loadCustomPerformanceAction } from "./performance-actions";
import { PerformanceDashboard } from "@/components/performance-dashboard";
import { SalesDashboard } from "@/components/sales-dashboard";
import { PlatformLogo } from "@/components/platform-logo";
import { buildSalesBlock } from "@/lib/sales-service";
import { DashboardSettings } from "./dashboard-settings";
import { resolveDashboardConfig } from "@/lib/ads/kpis";
import { collectEventLabels, eventOptions } from "@/lib/ads/events";
import { listCustomMetrics } from "@/lib/custom-metrics";
import { TaskCard, type TaskCardData } from "@/components/task-card";
import { Button, Card } from "@/components/ui";
import { AREA_META } from "@/lib/tasks";
import { listActiveUsers, listClientMembers, listTeamCandidates } from "@/lib/queries";
import { getOnboarding } from "@/lib/onboarding-service";
import { OnboardingProgress } from "@/components/onboarding-progress";
import { parseTaskFilters, hasActiveFilters } from "@/lib/task-filters";
import { TaskFilterBar } from "@/components/task-filter-bar";
import type { TaskArea } from "@/db/schema";

export default async function ClientProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user, "clientes.ver")) redirect("/");
  // Escopo por cargo: PM só acessa os seus clientes.
  if (!(await canAccessClient(user, id))) redirect("/clientes");

  const [client] = await tenantDb((tx) => tx
    .select({
      id: clients.id,
      name: clients.name,
      company: clients.company,
      isActive: clients.isActive,
      dashboardConfig: clients.dashboardConfig,
      pmName: users.name,
    })
    .from(clients)
    .leftJoin(users, eq(clients.pmId, users.id))
    .where(eq(clients.id, id))
    .limit(1));
  if (!client) notFound();

  const sp = await searchParams;
  const filters = parseTaskFilters(sp);
  const shopifyStatus = typeof sp.shopify === "string" ? sp.shopify : null;
  const canEditClient = can(user, "clientes.editar");
  const [taskRows, activeUsers, members, teamCandidates, onboarding] = await Promise.all([
    listTasksByClient(id, filters),
    listActiveUsers(),
    listClientMembers(id),
    canEditClient ? listTeamCandidates() : Promise.resolve([]),
    getOnboarding(id),
  ]);
  const tasks = taskRows as unknown as TaskCardData[];

  const contacts = await tenantDb((tx) => tx
    .select({
      id: clientUsers.id,
      name: clientUsers.name,
      email: clientUsers.email,
      isActive: clientUsers.isActive,
    })
    .from(clientUsers)
    .where(eq(clientUsers.clientId, id)));

  // Performance (Fase 5): integrações + blocos de métricas (cache).
  const showPerformance =
    can(user, "performance.ver_cliente") || can(user, "performance.ver_carteira");
  const canManageIntegrations =
    can(user, "clientes.gerenciar_integracoes") || user.isAdmin;
  const [integrations, perfBlocks, customMetrics] = await Promise.all([
    canManageIntegrations ? getClientIntegrations(user.organizationId, id) : Promise.resolve([]),
    showPerformance ? buildPerformanceBlocks(user.organizationId, id) : Promise.resolve([]),
    showPerformance ? listCustomMetrics(user.organizationId) : Promise.resolve([]),
  ]);
  // Vendas da Shopify cruzadas com as campanhas (null se não há loja conectada).
  const salesBlock = showPerformance ? await buildSalesBlock(user.organizationId, id, perfBlocks) : null;
  const perfPayloads = perfBlocks.flatMap((b) => Object.values(b.periods));

  // KPIs/gráficos do dashboard interno (definidos pelo PM; nulo = padrão).
  const dashCfg = resolveDashboardConfig(client.dashboardConfig);
  const canDefineKpis = user.isAdmin || can(user, "clientes.definir_kpis");

  // Agrupa por área (o projeto do cliente cruza áreas — D7).
  const byArea = new Map<string, TaskCardData[]>();
  for (const t of tasks) {
    if (!byArea.has(t.area)) byArea.set(t.area, []);
    byArea.get(t.area)!.push(t);
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href="/clientes" className="text-sm text-brand-600 hover:underline">
          ← Clientes
        </Link>
        <div className="mt-2 flex items-end justify-between">
          <div>
            <p className="eyebrow text-xs text-ink-400">Projeto</p>
            <h1 className="mt-1 font-display text-4xl text-ink-950">
              {client.name}
            </h1>
            <p className="mt-1 text-sm text-ink-500">
              {client.company ? `${client.company} · ` : ""}
              PM: {client.pmName ?? "— sem PM —"}
              {!client.isActive && " · inativo"}
            </p>
          </div>
          <div className="flex gap-2">
            <Link href={`/clientes/${client.id}/onboarding`}>
              <Button variant="secondary">Onboarding</Button>
            </Link>
            <Link href={`/chat/${client.id}`}>
              <Button variant="secondary">Chat da equipe</Button>
            </Link>
            {agentsEnabled() && (
              <Link href={`/clientes/${client.id}/documentos`}>
                <Button variant="secondary">Documentos</Button>
              </Link>
            )}
            {can(user, "tarefas.criar") && (
              <Link href={`/tarefas/nova?clientId=${client.id}`}>
                <Button>Nova tarefa</Button>
              </Link>
            )}
          </div>
        </div>
      </div>

      {onboarding && onboarding.status !== "concluido" && (
        <Link href={`/clientes/${client.id}/onboarding`} className="block">
          <OnboardingProgress onboarding={onboarding} />
        </Link>
      )}

      <TaskFilterBar
        users={activeUsers.map((u) => ({ id: u.id, name: u.name }))}
        resultCount={tasks.length}
      />

      {tasks.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">
            {hasActiveFilters(filters)
              ? "Nenhuma tarefa com esses filtros."
              : "Nenhuma tarefa em aberto para este cliente."}
          </p>
        </Card>
      ) : (
        <div className="space-y-6">
          {[...byArea.keys()].map((area) => (
            <section key={area}>
              <div className="mb-2 flex items-center gap-2">
                <h2 className="text-sm font-semibold text-ink-700">
                  {AREA_META[area as TaskArea]?.label ?? area}
                </h2>
                <span className="text-xs text-ink-400">
                  {byArea.get(area)!.length}
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {byArea.get(area)!.map((t) => (
                  <TaskCard key={t.id} task={t} showAssignee />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {showPerformance && perfBlocks.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold text-ink-700">
            Performance de campanhas
          </h2>
          {canDefineKpis && (
            <div className="mb-4">
              <DashboardSettings
                clientId={client.id}
                initialKpis={dashCfg.kpis}
                initialCharts={dashCfg.charts}
                isCustom={dashCfg.customKpis || client.dashboardConfig !== null}
                events={eventOptions(perfPayloads)}
                eventLabels={collectEventLabels(perfPayloads)}
                customMetrics={customMetrics}
              />
            </div>
          )}
          <PerformanceDashboard
            blocks={perfBlocks}
            kpis={dashCfg.customKpis ? dashCfg.kpis : undefined}
            charts={dashCfg.charts}
            loadCustom={loadCustomPerformanceAction.bind(null, client.id)}
            customMetrics={customMetrics}
          />
        </section>
      )}

      {salesBlock && (
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-700">
            <PlatformLogo platform="shopify" size={16} />
            Vendas × Campanhas (Shopify)
          </h2>
          <SalesDashboard block={salesBlock} />
        </section>
      )}

      {canManageIntegrations && (
        <IntegrationsPanel
          clientId={client.id}
          integrations={integrations.map((i) => ({
            id: i.id,
            platform: i.platform,
            externalAccountId: i.externalAccountId,
            status: i.status,
            hasCredential: Boolean(i.credentialCipher),
            lastError: i.lastError,
            lastSyncedAt: i.lastSyncedAt ? i.lastSyncedAt.toISOString() : null,
          }))}
          canManage={canManageIntegrations}
          shopifyStatus={shopifyStatus}
        />
      )}

      <TeamPanel
        clientId={client.id}
        pmName={client.pmName}
        members={members}
        candidates={teamCandidates}
        canManage={canEditClient}
      />

      <PortalContacts
        clientId={client.id}
        contacts={contacts}
        canManage={can(user, "clientes.editar")}
      />
    </div>
  );
}
