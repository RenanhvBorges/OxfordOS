"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { materializeRecurrences } from "@/lib/recurrence";
import { db } from "@/db";
import { tasks, users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getCurrentUser, can } from "@/lib/session";
import { parseLocalInput } from "@/lib/dates";
import { canMutateTask, canReassignTask, canDeleteTask, canAccessClient } from "@/lib/scope";
import {
  createTask,
  updateTask,
  changeTaskStatus,
  addTaskLink,
  removeTaskLink,
  deleteTask,
  logTaskActivity,
  type TaskInput,
} from "@/lib/task-service";
import type { TaskStatus } from "@/db/schema";

export type TaskActionResult = {
  ok: boolean;
  error?: string;
  message?: string;
  id?: string;
};


function parseTaskForm(formData: FormData): TaskInput {
  const s = (k: string) => {
    const v = String(formData.get(k) ?? "").trim();
    return v === "" ? null : v;
  };
  return {
    title: String(formData.get("title") ?? "").trim(),
    description: s("description"),
    objective: s("objective"),
    assigneeId: s("assigneeId"),
    clientId: s("clientId"),
    area: String(formData.get("area") ?? "geral").trim() || "geral",
    platform: s("platform"),
    startDate: parseLocalInput(s("startDate")),
    dueDate: parseLocalInput(s("dueDate")),
    recurrence: String(formData.get("recurrence") ?? "nenhuma").trim() || "nenhuma",
    briefing: s("briefing"),
    budget: s("budget"),
    requiresClientApproval: formData.get("requiresClientApproval") === "on",
    parentTaskId: s("parentTaskId"),
  };
}

/**
 * Regra de mutação: admin, responsável, criador, ou quem tem tarefas.editar
 * E enxerga a tarefa (PM só mexe nas tarefas dos seus clientes).
 */
async function canMutate(taskId: string) {
  const user = await getCurrentUser();
  if (!user) return { user: null, task: null, allowed: false };
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!task) return { user, task: null, allowed: false };
  return { user, task, allowed: await canMutateTask(user, task) };
}

export async function createTaskAction(
  formData: FormData,
): Promise<TaskActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!can(user, "tarefas.criar")) {
    return { ok: false, error: "Sem permissão para criar tarefas." };
  }

  const input = parseTaskForm(formData);
  if (!input.title) return { ok: false, error: "O título (What) é obrigatório." };
  if (input.startDate && input.dueDate && input.startDate > input.dueDate) {
    return { ok: false, error: "O início não pode ser depois do prazo." };
  }

  // Subtarefa: exige poder mexer na tarefa-mãe e herda o "onde" dela.
  if (input.parentTaskId) {
    const { task: parent, allowed } = await canMutate(input.parentTaskId);
    if (!parent) return { ok: false, error: "Tarefa-mãe não encontrada." };
    if (!allowed) return { ok: false, error: "Sem permissão nesta tarefa." };
    if (parent.parentTaskId) {
      return { ok: false, error: "Subtarefas têm um nível só." };
    }
    input.clientId = input.clientId ?? parent.clientId;
    if (!formData.get("area")) input.area = parent.area;
  }

  if (input.clientId && !(await canAccessClient(user, input.clientId))) {
    return { ok: false, error: "Você não tem acesso a este cliente." };
  }

  // Atribuir a outro exige permissão específica (a menos que seja para si).
  const assignee = input.assigneeId ?? user.id;
  if (assignee !== user.id && !user.isAdmin && !can(user, "tarefas.criar_para_outros")) {
    return {
      ok: false,
      error: "Sem permissão para atribuir tarefa a outra pessoa.",
    };
  }
  input.assigneeId = assignee;

  const task = await createTask(input, user.id);
  if (input.recurrence !== "nenhuma") after(() => materializeRecurrences());
  revalidatePath("/");
  revalidatePath("/tarefas/" + task.id);
  return { ok: true, message: "Tarefa criada.", id: task.id };
}

export async function updateTaskAction(
  taskId: string,
  formData: FormData,
): Promise<TaskActionResult> {
  const { user, task, allowed } = await canMutate(taskId);
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!task || !allowed) {
    return { ok: false, error: "Sem permissão para editar esta tarefa." };
  }

  const { parentTaskId: _ignored, ...input } = parseTaskForm(formData);
  void _ignored; // a edição nunca move a tarefa de/para outra tarefa-mãe
  if (!input.title) return { ok: false, error: "O título (What) é obrigatório." };
  if (input.startDate && input.dueDate && input.startDate > input.dueDate) {
    return { ok: false, error: "O início não pode ser depois do prazo." };
  }

  if (
    input.clientId &&
    input.clientId !== task.clientId &&
    !(await canAccessClient(user, input.clientId))
  ) {
    return { ok: false, error: "Você não tem acesso a este cliente." };
  }

  // Responsável: campo ausente (sem permissão de reatribuir) = mantém.
  const changes: Partial<TaskInput> = { ...input };
  if (!formData.has("assigneeId")) {
    delete changes.assigneeId;
  } else if ((input.assigneeId ?? null) !== (task.assigneeId ?? null)) {
    if (!(await canReassignTask(user, task))) {
      return {
        ok: false,
        error:
          "Só um superior (PM ou administrador) pode passar esta tarefa para outra pessoa.",
      };
    }
  }

  await updateTask(taskId, changes, user.id);
  if (changes.recurrence && changes.recurrence !== "nenhuma") {
    after(() => materializeRecurrences());
  }
  if (changes.assigneeId !== undefined && changes.assigneeId !== task.assigneeId) {
    await logAssignment(taskId, changes.assigneeId ?? null, user.id);
  }
  revalidatePath("/tarefas/" + taskId);
  revalidatePath("/");
  return { ok: true, message: "Tarefa atualizada." };
}

async function logAssignment(taskId: string, assigneeId: string | null, userId: string) {
  let name = "ninguém (a definir)";
  if (assigneeId) {
    const [u] = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, assigneeId))
      .limit(1);
    name = u?.name ?? "—";
  }
  await logTaskActivity(taskId, userId, "atribuiu", `Responsável: ${name}`);
}

export async function changeStatusAction(
  taskId: string,
  next: TaskStatus,
  reason?: string,
): Promise<TaskActionResult> {
  const { user, allowed } = await canMutate(taskId);
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!allowed) return { ok: false, error: "Sem permissão." };

  // Reprovar exige motivo: quem executa precisa saber o que ajustar.
  const motivo = reason?.trim() ?? "";
  if (next === "reprovada" && !motivo) {
    return { ok: false, error: "Informe o motivo da reprovação." };
  }

  // Admin pode furar a ordem das etapas de onboarding.
  const res = await changeTaskStatus(taskId, next, user.id, {
    skipPrerequisites: user.isAdmin,
  });
  if (!res.ok) return res;
  if (next === "reprovada") {
    await logTaskActivity(taskId, user.id, "reprovou", `Motivo: ${motivo}`);
  }
  revalidatePath("/tarefas/" + taskId);
  revalidatePath("/");
  return { ok: true };
}

export async function addLinkAction(
  taskId: string,
  url: string,
  title: string,
): Promise<TaskActionResult> {
  const { user, allowed } = await canMutate(taskId);
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!allowed) return { ok: false, error: "Sem permissão." };
  if (!url.trim()) return { ok: false, error: "Informe uma URL." };

  await addTaskLink(taskId, url.trim(), title.trim() || null, user.id);
  revalidatePath("/tarefas/" + taskId);
  return { ok: true };
}

export async function removeLinkAction(
  taskId: string,
  linkId: string,
): Promise<TaskActionResult> {
  const { user, allowed } = await canMutate(taskId);
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!allowed) return { ok: false, error: "Sem permissão." };
  await removeTaskLink(linkId, user.id);
  revalidatePath("/tarefas/" + taskId);
  return { ok: true };
}

export async function runRecurrenceAction(): Promise<TaskActionResult> {
  const user = await getCurrentUser();
  if (!user?.isAdmin) return { ok: false, error: "Ação restrita a admins." };
  const res = await materializeRecurrences();
  revalidatePath("/");
  return {
    ok: true,
    message: `${res.created} ocorrência(s) gerada(s) em ${res.series} série(s).`,
  };
}

export async function deleteTaskAction(taskId: string): Promise<TaskActionResult> {
  const { user, task } = await canMutate(taskId);
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!task || !(await canDeleteTask(user, task))) {
    return { ok: false, error: "Só quem criou a tarefa (ou um administrador) pode excluí-la." };
  }
  await deleteTask(taskId);
  revalidatePath("/");
  redirect("/");
}
