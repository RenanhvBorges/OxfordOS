import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser, can } from "@/lib/session";
import { getTaskDetail } from "@/lib/task-service";
import { listSosForTask } from "@/lib/head-service";
import { listClients, listActiveUsers } from "@/lib/queries";
import { Badge } from "@/components/ui";
import { STATUS_META, AREA_META, RECURRENCE_META, isOverdue } from "@/lib/tasks";
import type { TaskStatus, TaskArea, Recurrence } from "@/db/schema";
import { TaskDetailClient } from "./task-detail-client";
import type { TaskCardData } from "@/components/task-card";
import type { TaskDefaults } from "@/components/task-form";

function toLocalInput(d: Date | null): string | null {
  if (!d) return null;
  // yyyy-MM-ddTHH:mm no fuso local
  const off = d.getTimezoneOffset();
  const local = new Date(d.getTime() - off * 60 * 1000);
  return local.toISOString().slice(0, 16);
}

export default async function TaskPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const detail = await getTaskDetail(id);
  if (!detail) notFound();

  const { task, full, links, subtasks, activity } = detail;
  const status = task.status as TaskStatus;

  const canMutate =
    user.isAdmin ||
    full.assigneeId === user.id ||
    full.createdBy === user.id ||
    can(user, "tarefas.editar");

  const [clients, users, sos] = await Promise.all([
    listClients(),
    listActiveUsers(),
    listSosForTask(id),
  ]);

  const defaults: TaskDefaults = {
    title: full.title,
    description: full.description,
    objective: full.objective,
    assigneeId: full.assigneeId,
    clientId: full.clientId,
    area: full.area,
    platform: full.platform,
    dueDate: toLocalInput(full.dueDate),
    recurrence: full.recurrence,
    briefing: full.briefing,
    budget: full.budget,
    requiresClientApproval: full.requiresClientApproval,
  };

  const detailFields = [
    { label: "What", value: full.description },
    { label: "Why", value: full.objective },
    { label: "Who", value: task.assigneeName },
    {
      label: "Where",
      value:
        [
          task.clientName,
          AREA_META[full.area as TaskArea]?.label,
          full.platform,
        ]
          .filter(Boolean)
          .join(" · ") || null,
    },
    {
      label: "When",
      value:
        [
          full.dueDate
            ? new Intl.DateTimeFormat("pt-BR", {
                day: "2-digit",
                month: "long",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              }).format(full.dueDate)
            : null,
          full.recurrence !== "nenhuma"
            ? RECURRENCE_META[full.recurrence as Recurrence].label
            : null,
        ]
          .filter(Boolean)
          .join(" · ") || null,
    },
    { label: "How", value: full.briefing },
    { label: "How much", value: full.budget },
  ];

  const overdue = isOverdue(full.dueDate, status);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/" className="text-sm text-brand-600 hover:underline">
          ← Minhas Tarefas
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl text-ink-950">{full.title}</h1>
          <Badge color={STATUS_META[status].color}>
            {STATUS_META[status].label}
          </Badge>
          {overdue && <Badge color="red">Atrasada</Badge>}
          {full.requiresClientApproval && (
            <Badge color="accent">Requer aprovação do cliente</Badge>
          )}
        </div>
      </div>

      <TaskDetailClient
        taskId={id}
        status={status}
        requiresClientApproval={full.requiresClientApproval}
        defaults={defaults}
        detailFields={detailFields}
        subtasks={subtasks as unknown as TaskCardData[]}
        links={links.map((l) => ({ id: l.id, url: l.url, title: l.title }))}
        activity={activity.map((a) => ({
          id: a.id,
          action: a.action,
          detail: a.detail,
          createdAt: a.createdAt.toISOString(),
          userName: a.userName,
        }))}
        clients={clients.map((c) => ({ id: c.id, name: c.name }))}
        users={users.map((u) => ({ id: u.id, name: u.name }))}
        canMutate={canMutate}
        sos={sos.map((s) => ({
          id: s.id,
          theme: s.theme,
          description: s.description,
          status: s.status,
          resolution: s.resolution,
          requesterName: s.requesterName,
          resolverName: s.resolverName,
          createdAt: s.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
