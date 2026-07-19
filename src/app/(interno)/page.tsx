import Link from "next/link";
import { getCurrentUser, can } from "@/lib/session";
import { listMyTasks } from "@/lib/task-service";
import { TaskCard, type TaskCardData } from "@/components/task-card";
import { Button, Card } from "@/components/ui";
import { STATUS_META } from "@/lib/tasks";
import type { TaskStatus } from "@/db/schema";

// Dashboard universal "Minhas Tarefas" (Princípio de design 3).
export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) return null;

  const tasks = (await listMyTasks(user.id)) as unknown as TaskCardData[];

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

      {tasks.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">
            Você não tem tarefas atribuídas. Quando algo for seu, aparece aqui.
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
