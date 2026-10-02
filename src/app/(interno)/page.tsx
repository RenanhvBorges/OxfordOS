import Link from "next/link";
import { getCurrentUser, can } from "@/lib/session";
import { listMyTasks } from "@/lib/task-service";
import { TaskCard, type TaskCardData } from "@/components/task-card";
import { Button, Card } from "@/components/ui";
import { STATUS_META } from "@/lib/tasks";
import type { TaskStatus } from "@/db/schema";
import { listClients } from "@/lib/queries";
import { visibleClientIdsFor } from "@/lib/scope";
import { parseTaskFilters, hasActiveFilters } from "@/lib/task-filters";
import { TaskFilterBar } from "@/components/task-filter-bar";

// Dashboard universal "Minhas Tarefas" (Princípio de design 3).
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  if (!user) return null;

  const filters = parseTaskFilters(await searchParams);
  const [rows, allClients, visibleIds] = await Promise.all([
    listMyTasks(user.id, filters),
    listClients(),
    visibleClientIdsFor(user),
  ]);
  const tasks = rows as unknown as TaskCardData[];
  const clientOptions = allClients
    .filter((c) => visibleIds === "all" || visibleIds.includes(c.id))
    .map((c) => ({ id: c.id, name: c.name }));

  // Agrupa por status na ordem da máquina de estados.
  const groups = new Map<TaskStatus, TaskCardData[]>();
  for (const t of tasks) {
    const s = t.status as TaskStatus;
    if (!groups.has(s)) groups.set(s, []);
    groups.get(s)!.push(t);
  }
  const orderedStatuses = [...groups.keys()].sort(
    (a, b) => STATUS_META[a].order - STATUS_META[b].order,
  );

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <p className="eyebrow text-xs text-ink-400">Painel pessoal</p>
          <h1 className="mt-1 font-display text-4xl text-ink-950">
            Minhas Tarefas
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Olá, {user.name.split(" ")[0]}. Tudo que é seu, em um só lugar.
          </p>
        </div>
        {can(user, "tarefas.criar") && (
          <Link href="/tarefas/nova">
            <Button>Nova tarefa</Button>
          </Link>
        )}
      </div>

      <TaskFilterBar clients={clientOptions} resultCount={tasks.length} />

      {tasks.length === 0 && hasActiveFilters(filters) ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">Nenhuma tarefa com esses filtros.</p>
        </Card>
      ) : tasks.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">
            Nenhuma tarefa em aberto com você. Quando algo for seu, aparece aqui.
          </p>
          {can(user, "tarefas.criar") && (
            <Link href="/tarefas/nova" className="mt-4 inline-block">
              <Button variant="secondary">Criar a primeira tarefa</Button>
            </Link>
          )}
        </Card>
      ) : (
        <div className="space-y-6">
          {orderedStatuses.map((status) => (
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
                  <TaskCard key={t.id} task={t} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
