import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { canAccessArea, listVisibleClients, taskScopeCondition } from "@/lib/scope";
import { listTasksByArea } from "@/lib/task-service";
import { TaskCard, type TaskCardData } from "@/components/task-card";
import { Card } from "@/components/ui";
import { AREA_META, STATUS_META } from "@/lib/tasks";
import { TASK_AREA, type TaskArea, type TaskStatus } from "@/db/schema";
import { listActiveUsers } from "@/lib/queries";
import { parseTaskFilters, hasActiveFilters } from "@/lib/task-filters";
import { TaskFilterBar } from "@/components/task-filter-bar";

export default async function AreaQueuePage({
  params,
  searchParams,
}: {
  params: Promise<{ area: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { area } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!TASK_AREA.includes(area as TaskArea)) notFound();
  // Escopo por cargo: só acessa filas de áreas que supervisiona/opera.
  if (!canAccessArea(user, area)) redirect("/filas");

  const filters = parseTaskFilters(await searchParams);
  const [rows, users, clients] = await Promise.all([
    taskScopeCondition(user).then((scope) => listTasksByArea(area, filters, scope)),
    listActiveUsers(),
    listVisibleClients(user),
  ]);
  const tasks = rows as unknown as TaskCardData[];

  const groups = new Map<TaskStatus, TaskCardData[]>();
  for (const t of tasks) {
    const s = t.status as TaskStatus;
    if (!groups.has(s)) groups.set(s, []);
    groups.get(s)!.push(t);
  }
  const ordered = [...groups.keys()].sort(
    (a, b) => STATUS_META[a].order - STATUS_META[b].order,
  );

  return (
    <div className="space-y-6">
      <div>
        <Link href="/filas" className="text-sm text-brand-600 hover:underline">
          ← Filas
        </Link>
        <p className="eyebrow mt-2 text-xs text-ink-400">Fila de área</p>
        <h1 className="mt-1 font-display text-4xl text-ink-950">
          {AREA_META[area as TaskArea].label}
        </h1>
      </div>

      <TaskFilterBar
        users={users.map((u) => ({ id: u.id, name: u.name }))}
        clients={clients.map((c) => ({ id: c.id, name: c.name }))}
        showArea={false}
        resultCount={tasks.length}
      />

      {tasks.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">
            {hasActiveFilters(filters)
              ? "Nenhuma tarefa com esses filtros."
              : "Nenhuma tarefa em aberto nesta fila."}
          </p>
        </Card>
      ) : (
        <div className="space-y-6">
          {ordered.map((status) => (
            <section key={status}>
              <div className="mb-2 flex items-center gap-2">
                <h2 className="text-sm font-semibold text-ink-700">
                  {STATUS_META[status].label}
                </h2>
                <span className="text-xs text-ink-400">
                  {groups.get(status)!.length}
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {groups.get(status)!.map((t) => (
                  <TaskCard key={t.id} task={t} showAssignee />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
