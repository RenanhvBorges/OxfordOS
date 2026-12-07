"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { materializeRecurrences } from "@/lib/recurrence";
import { db } from "@/db";
import { agentClients, aiAgents, tasks, users } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { getCurrentUser, can } from "@/lib/session";
import { runAgentTask } from "@/lib/agents/task-runner";
import { checkAgentAssignee, parseAssigneeValue } from "@/lib/agents/task-assign";
import { parseLocalInput } from "@/lib/dates";
import { canViewTask, canMutateTask, canReassignTask, canDeleteTask, canAccessClient } from "@/lib/scope";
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
import { TASK_AREA, TASK_STATUS, RECURRENCE, type TaskStatus } from "@/db/schema";
import { LIMITS, firstTooLong, isOneOf, safeHttpsUrl } from "@/lib/validation";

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
    // "agent:<id>" = agente de IA; qualquer outro valor é o id de uma pessoa.
    ...(() => {
      const a = parseAssigneeValue(s("assigneeId"));
      return { assigneeId: a.userId, assigneeAgentId: a.agentId };
    })(),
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
 * Valida enums e tamanhos de uma tarefa vinda do formulário (os campos podem
 * chegar forjados: um `recurrence` fora da lista travava o motor de
 * recorrência). Devolve a mensagem de erro ou null.
 */
function validateTaskInput(input: TaskInput): string | null {
  if (!input.title) return "O título (What) é obrigatório.";
  if (!isOneOf(input.area, TASK_AREA)) return "Área inválida.";
  if (!isOneOf(input.recurrence, RECURRENCE)) return "Recorrência inválida.";
  if (input.startDate && input.dueDate && input.startDate > input.dueDate) {
    return "O início não pode ser depois do prazo.";
  }
  const tooLong = firstTooLong({
    "Título": { value: input.title, max: LIMITS.title },
    "Descrição": { value: input.description, max: LIMITS.long },
    "Objetivo": { value: input.objective, max: LIMITS.long },
    "Briefing": { value: input.briefing, max: LIMITS.long },
    "Plataforma": { value: input.platform, max: LIMITS.short },
    "Verba": { value: input.budget, max: LIMITS.short },
  });
  return tooLong ? `O campo "${tooLong}" está longo demais.` : null;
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

  const invalid = validateTaskInput(input);
  if (invalid) return { ok: false, error: invalid };

  if (input.clientId && !(await canAccessClient(user, input.clientId))) {
    return { ok: false, error: "Você não tem acesso a este cliente." };
  }

  if (input.assigneeAgentId) {
    // Agente próprio: não conta como "atribuir a outra pessoa".
    const chk = await checkAgentAssignee(user, input.assigneeAgentId, input.clientId ?? null);
    if (!chk.ok) return chk;
  } else {
    // Atribuir a outro exige permissão específica (a menos que seja para si).
    const assignee = input.assigneeId ?? user.id;
    if (assignee !== user.id && !user.isAdmin && !can(user, "tarefas.criar_para_outros")) {
      return {
        ok: false,
        error: "Sem permissão para atribuir tarefa a outra pessoa.",
      };
    }
    input.assigneeId = assignee;
  }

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
  const invalid = validateTaskInput({ ...input, parentTaskId: null });
  if (invalid) return { ok: false, error: invalid };

  if (
    input.clientId &&
    input.clientId !== task.clientId &&
    !(await canAccessClient(user, input.clientId))
  ) {
    return { ok: false, error: "Você não tem acesso a este cliente." };
  }

  // Responsável: campo ausente (sem permissão de reatribuir) = mantém.
  const changes: Partial<TaskInput> & { agentStartedAt?: null } = { ...input };
  if (!formData.has("assigneeId")) {
    delete changes.assigneeId;
    delete changes.assigneeAgentId;
  } else {
    const sameUser = (input.assigneeId ?? null) === (task.assigneeId ?? null);
    const sameAgent = (input.assigneeAgentId ?? null) === (task.assigneeAgentId ?? null);
    if (!sameUser || !sameAgent) {
      if (!(await canReassignTask(user, task))) {
        return {
          ok: false,
          error:
            "Só um superior (PM ou administrador) pode passar esta tarefa para outra pessoa.",
        };
      }
      if (input.assigneeAgentId) {
        const chk = await checkAgentAssignee(user, input.assigneeAgentId, input.clientId ?? null);
        if (!chk.ok) return chk;
        changes.agentStartedAt = null; // novo agente: a execução vale de novo
      }
    } else if (input.assigneeAgentId) {
      // Mesmo agente, mas o cliente mudou: o vínculo precisa continuar valendo.
      if ((input.clientId ?? null) !== (task.clientId ?? null)) {
        const chk = await checkAgentAssignee(user, input.assigneeAgentId, input.clientId ?? null);
        if (!chk.ok) return chk;
      }
    }
  }

  if (task.assigneeAgentId) {
    // Agente pendente (ainda não executou): o texto da tarefa vira o prompt dele, que roda com as
    // ferramentas do dono. Só o dono do agente pode mudar o conteúdo nesse intervalo.
    const contentChanged =
      (input.title ?? "") !== task.title ||
      (input.description ?? null) !== (task.description ?? null) ||
      (input.objective ?? null) !== (task.objective ?? null) ||
      (input.briefing ?? null) !== (task.briefing ?? null);
    if (contentChanged && !task.agentStartedAt) {
      const [ag] = await db
        .select({ ownerId: aiAgents.ownerId })
        .from(aiAgents)
        .where(eq(aiAgents.id, task.assigneeAgentId))
        .limit(1);
      if (ag && ag.ownerId !== user.id) {
        return {
          ok: false,
          error: "Esta tarefa está atribuída a um agente que ainda não a executou: só o dono do agente pode alterar título, descrição, objetivo e briefing.",
        };
      }
    }
    // Trocou o cliente sem mexer no responsável: o vínculo do agente com o novo cliente precisa valer.
    if (changes.assigneeAgentId === undefined && (input.clientId ?? null) !== (task.clientId ?? null)) {
      const [ag] = await db
        .select({ ownerId: aiAgents.ownerId })
        .from(aiAgents)
        .where(eq(aiAgents.id, task.assigneeAgentId))
        .limit(1);
      if (ag) {
        const [link] = input.clientId
          ? await db
              .select({ c: agentClients.clientId })
              .from(agentClients)
              .where(and(eq(agentClients.agentId, task.assigneeAgentId), eq(agentClients.clientId, input.clientId)))
              .limit(1)
          : [];
        if (!link) {
          return { ok: false, error: "O agente responsável não está vinculado ao novo cliente." };
        }
      }
    }
  }

  await updateTask(taskId, changes, user.id);
  if (changes.recurrence && changes.recurrence !== "nenhuma") {
    after(() => materializeRecurrences());
  }
  if (
    (changes.assigneeId !== undefined && changes.assigneeId !== task.assigneeId) ||
    (changes.assigneeAgentId !== undefined && changes.assigneeAgentId !== task.assigneeAgentId)
  ) {
    await logAssignment(taskId, changes.assigneeId ?? null, user.id, changes.assigneeAgentId ?? null);
  }
  revalidatePath("/tarefas/" + taskId);
  revalidatePath("/");
  return { ok: true, message: "Tarefa atualizada." };
}

async function logAssignment(
  taskId: string,
  assigneeId: string | null,
  userId: string,
  agentId: string | null = null,
) {
  let name = "ninguém (a definir)";
  if (agentId) {
    const [a] = await db.select({ name: aiAgents.name }).from(aiAgents).where(eq(aiAgents.id, agentId)).limit(1);
    name = `${a?.name ?? "—"} (agente de IA)`;
  } else if (assigneeId) {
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
  if (!isOneOf(next, TASK_STATUS)) return { ok: false, error: "Status inválido." };
  const { user, allowed } = await canMutate(taskId);
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!allowed) return { ok: false, error: "Sem permissão." };

  // Reprovar exige motivo: quem executa precisa saber o que ajustar.
  const motivo = reason?.trim() ?? "";
  if (next === "reprovada" && !motivo) {
    return { ok: false, error: "Informe o motivo da reprovação." };
  }
  if (motivo.length > LIMITS.comment) {
    return { ok: false, error: "O motivo está longo demais." };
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
  const safeUrl = safeHttpsUrl(url);
  if (!safeUrl) {
    return { ok: false, error: "Informe um link válido começando com https://." };
  }
  if (title.trim().length > LIMITS.short) {
    return { ok: false, error: "O título do link está longo demais." };
  }

  await addTaskLink(taskId, safeUrl, title.trim() || null, user.id);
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
  // O link precisa ser DESTA tarefa: a permissão foi checada nela.
  await removeTaskLink(linkId, taskId, user.id);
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

/** "Executar agora/de novo": só o dono do agente responsável. A execução roda aqui e pode levar dezenas de segundos. */
export async function rerunAgentTaskAction(taskId: string): Promise<TaskActionResult> {
  const user = await getCurrentUser();
  if (!user || !user.isActive) return { ok: false, error: "Não autenticado." };
  if (!can(user, "agentes.gerenciar")) return { ok: false, error: "Sem permissão para usar agentes." };
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!task || !(await canViewTask(user, task))) return { ok: false, error: "Tarefa não encontrada." };
  const res = await runAgentTask(taskId, { manualBy: user.id });
  revalidatePath("/tarefas/" + taskId);
  revalidatePath("/");
  return res.ok ? { ok: true, message: "Agente executou a tarefa." } : res;
}
