import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/db";
import {
  clients,
  users,
  clientUsers,
  clientResultsBaseline,
  clientMonthlyResults,
} from "@/db/schema";
import { asc, eq } from "drizzle-orm";
import { getCurrentUser, can } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import { listTasksByClient } from "@/lib/task-service";
import { getClientIntegrations, buildPerformanceBlocks } from "@/lib/metrics-service";
import { PortalContacts } from "./portal-contacts";
import { IntegrationsPanel } from "./integrations-panel";
import { TeamPanel } from "./team-panel";
import { ManualResultsPanel } from "./manual-results-panel";
import { todayISO } from "@/lib/manual-results";
import { PerformanceDashboard } from "@/components/performance-dashboard";
import { TaskCard, type TaskCardData } from "@/components/task-card";
import { Button, Card, Badge } from "@/components/ui";
import { AREA_META } from "@/lib/tasks";
import { listActiveUsers, listClientMembers, listTrafficManagers } from "@/lib/queries";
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

  const [client] = await db
    .select({
      id: clients.id,
      name: clients.name,
      company: clients.company,
      isActive: clients.isActive,
      pmName: users.name,
    })
    .from(clients)
    .leftJoin(users, eq(clients.pmId, users.id))
    .where(eq(clients.id, id))
    .limit(1);
  if (!client) notFound();

  const filters = parseTaskFilters(await searchParams);
  const canEditClient = can(user, "clientes.editar");
  const [taskRows, activeUsers, members, trafficManagers] = await Promise.all([
    listTasksByClient(id, filters),
    listActiveUsers(),
    listClientMembers(id),
    canEditClient ? listTrafficManagers() : Promise.resolve([]),
  ]);
  const tasks = taskRows as unknown as TaskCardData[];

  const contacts = await db
    .select({
      id: clientUsers.id,
      name: clientUsers.name,
      email: clientUsers.email,
      isActive: clientUsers.isActive,
    })
    .from(clientUsers)
    .where(eq(clientUsers.clientId, id));

  // Performance (Fase 5): integrações + blocos de métricas (cache).
  const showPerformance =
    can(user, "performance.ver_cliente") || can(user, "performance.ver_carteira");
  const canManageIntegrations =
    can(user, "clientes.gerenciar_integracoes") || user.isAdmin;
  const [integrations, perfBlocks] = await Promise.all([
    canManageIntegrations ? getClientIntegrations(id) : Promise.resolve([]),
    showPerformance ? buildPerformanceBlocks(id) : Promise.resolve([]),
  ]);

  // Resultados lançados à mão (clientes sem API): só o admin do sistema vê.
  const [manualBaseline, manualMonths] = user.isAdmin
    ? await Promise.all([
        db
          .select()
          .from(clientResultsBaseline)
          .where(eq(clientResultsBaseline.clientId, id))
          .limit(1),
        db
          .select()
          .from(clientMonthlyResults)
          .where(eq(clientMonthlyResults.clientId, id))
          .orderBy(asc(clientMonthlyResults.month)),
      ])
    : [[], []];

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
          {can(user, "tarefas.criar") && (
            <Link href={`/tarefas/nova?clientId=${client.id}`}>
              <Button>Nova tarefa</Button>
            </Link>
          )}
        </div>
      </div>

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
          <PerformanceDashboard blocks={perfBlocks} />
        </section>
      )}

      {user.isAdmin && (
        <ManualResultsPanel
          clientId={client.id}
          today={todayISO()}
          baseline={
            manualBaseline[0]
              ? {
                  contractStartDate: manualBaseline[0].contractStartDate,
                  dailySpend: manualBaseline[0].dailySpend,
                  dailyOrders: manualBaseline[0].dailyOrders,
                  avgTicket: manualBaseline[0].avgTicket,
                  notes: manualBaseline[0].notes,
                }
              : null
          }
          months={manualMonths.map((m) => ({
            id: m.id,
            month: m.month,
            adSpend: m.adSpend,
            orders: m.orders,
            revenue: m.revenue,
            notes: m.notes,
          }))}
        />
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
        />
      )}

      <TeamPanel
        clientId={client.id}
        pmName={client.pmName}
        members={members}
        candidates={trafficManagers}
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
