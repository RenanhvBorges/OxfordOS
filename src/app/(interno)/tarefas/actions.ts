"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getCurrentUser, can } from "@/lib/session";
import {
  createTask,
  updateTask,
  changeTaskStatus,
  addTaskLink,
  removeTaskLink,
  deleteTask,
  type TaskInput,
} from "@/lib/task-service";
import type { TaskStatus } from "@/db/schema";

export type TaskActionResult = {
  ok: boolean;
  error?: string;
  message?: string;
  id?: string;
};

function parseDue(value: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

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
    dueDate: parseDue(s("dueDate")),
    recurrence: String(formData.get("recurrence") ?? "nenhuma").trim() || "nenhuma",
    briefing: s("briefing"),
    budget: s("budget"),
    requiresClientApproval: formData.get("requiresClientApproval") === "on",
    parentTaskId: s("parentTaskId"),
  };
}

/** Regra de mutação: admin, responsável, criador ou quem tem tarefas.editar. */
async function canMutate(taskId: string) {
  const user = await getCurrentUser();
  if (!user) return { user: null, task: null, allowed: false };
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!task) return { user, task: null, allowed: false };
  const allowed =
    user.isAdmin ||
    task.assigneeId === user.id ||
    task.createdBy === user.id ||
    can(user, "tarefas.editar");
  return { user, task, allowed };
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
  revalidatePath("/");
  revalidatePath("/tarefas/" + task.id);
  return { ok: true, message: "Tarefa criada.", id: task.id };
}

export async function updateTaskAction(
  taskId: string,
  formData: FormData,
): Promise<TaskActionResult> {
  const { user, allowed } = await canMutate(taskId);
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!allowed) return { ok: false, error: "Sem permissão para editar esta tarefa." };

  const input = parseTaskForm(formData);
  if (!input.title) return { ok: false, error: "O título (What) é obrigatório." };

  await updateTask(taskId, input, user.id);
  revalidatePath("/tarefas/" + taskId);
  revalidatePath("/");
  return { ok: true, message: "Tarefa atualizada." };
}

export async function changeStatusAction(
  taskId: string,
  next: TaskStatus,
): Promise<TaskActionResult> {
  const { user, allowed } = await canMutate(taskId);
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!allowed) return { ok: false, error: "Sem permissão." };

  const res = await changeTaskStatus(taskId, next, user.id);
  if (!res.ok) return res;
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
  const { materializeRecurrences } = await import("@/lib/recurrence");
  const res = await materializeRecurrences();
  revalidatePath("/");
  return {
    ok: true,
    message: `${res.created} ocorrência(s) gerada(s) em ${res.series} série(s).`,
  };
}

export async function deleteTaskAction(taskId: string): Promise<TaskActionResult> {
  const { user, allowed } = await canMutate(taskId);
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!allowed) return { ok: false, error: "Sem permissão." };
  await deleteTask(taskId);
  revalidatePath("/");
  redirect("/");
}
