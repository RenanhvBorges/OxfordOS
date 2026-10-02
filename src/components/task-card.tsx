import Link from "next/link";
import { Badge } from "@/components/ui";
import { STATUS_META, AREA_META, isOverdue } from "@/lib/tasks";
import type { TaskStatus, TaskArea } from "@/db/schema";
import { TZ } from "@/lib/dates";

export interface TaskCardData {
  id: string;
  title: string;
  status: string;
  area: string;
  dueDate: Date | null;
  clientName: string | null;
  assigneeName: string | null;
  requiresClientApproval: boolean;
  recurrence: string;
}

function formatDue(d: Date) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: TZ,
    day: "2-digit",
    month: "short",
  }).format(d);
}

export function TaskCard({
  task,
  showAssignee = false,
}: {
  task: TaskCardData;
  showAssignee?: boolean;
}) {
  const status = task.status as TaskStatus;
  const meta = STATUS_META[status];
  const overdue = isOverdue(task.dueDate, status);

  return (
    <Link
      href={`/tarefas/${task.id}`}
      className="block rounded-xl border border-ink-200 bg-white p-4 shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-ink-900">{task.title}</p>
        <Badge color={meta.color}>{meta.label}</Badge>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500">
        <span className="font-medium text-ink-600">
          {AREA_META[task.area as TaskArea]?.label ?? task.area}
        </span>
        {task.clientName && <span>· {task.clientName}</span>}
        {showAssignee && task.assigneeName && (
          <span>· {task.assigneeName}</span>
        )}
        {task.dueDate && (
          <span className={overdue ? "font-semibold text-danger" : ""}>
            · {overdue ? "Atrasada" : "Prazo"} {formatDue(task.dueDate)}
          </span>
        )}
        {task.recurrence !== "nenhuma" && <span>· recorrente</span>}
        {task.requiresClientApproval && (
          <Badge color="accent" className="ml-auto">
            aprovação
          </Badge>
        )}
      </div>
    </Link>
  );
}
