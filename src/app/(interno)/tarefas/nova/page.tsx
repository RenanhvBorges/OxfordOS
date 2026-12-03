import { redirect } from "next/navigation";
import { getCurrentUser, can } from "@/lib/session";
import { listActiveUsers } from "@/lib/queries";
import { listVisibleClients } from "@/lib/scope";
import { listAssignableAgents } from "@/lib/agents/task-assign";
import { TaskForm } from "@/components/task-form";

export default async function NovaTarefaPage({
  searchParams,
}: {
  searchParams: Promise<{ clientId?: string; area?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user, "tarefas.criar")) redirect("/");

  const { clientId, area } = await searchParams;
  const [clients, users, agents] = await Promise.all([
    listVisibleClients(user),
    listActiveUsers(),
    listAssignableAgents(user),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-xs text-ink-400">Nova tarefa</p>
        <h1 className="mt-1 font-display text-4xl text-ink-950">
          Criar tarefa
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Estruture a tarefa pelo método 5W2H.
        </p>
      </div>

      <TaskForm
        mode="create"
        defaults={{ assigneeId: user.id, clientId: clientId ?? null, area }}
        clients={clients.map((c) => ({ id: c.id, name: c.name }))}
        users={users.map((u) => ({ id: u.id, name: u.name }))}
        agents={agents}
      />
    </div>
  );
}
