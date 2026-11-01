import "server-only";
import { db } from "@/db";
import {
  clients,
  clientMembers,
  clientOnboardings,
  clientOnboardingSteps,
  onboardingTemplateSteps,
  roles,
  tasks,
  taskActivity,
  userRoles,
  users,
  ONBOARDING_PHASE,
  ONBOARDING_ROLE,
  TASK_AREA,
  type OnboardingRole,
  type TaskStatus,
} from "@/db/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { businessDayAt } from "./business-hours";
import { notifyUsers } from "./notification-service";
import { isOverdue } from "./tasks";
import { PHASE_META, phaseLabel, roleLabel } from "./onboarding-meta";
import { canAccessClient, seesEverything } from "./scope";
import type { CurrentUser } from "./session";

/**
 * Onboarding de clientes. O admin mantém um modelo de etapas; ao iniciar o
 * onboarding de um cliente, o modelo é copiado (mudanças futuras no modelo não
 * afetam onboardings em andamento) e cada etapa vira uma tarefa real, com
 * responsável resolvido pela Equipe do cliente e prazo em D0 + N dias úteis.
 */

/** Prazo das etapas: fim do expediente do dia útil. */
const DUE_HOUR = 18;
const START_HOUR = 9;

// ---------------------------------------------------------------------------
// Modelo (Administração → Onboarding)
// ---------------------------------------------------------------------------

export type TemplateStep = typeof onboardingTemplateSteps.$inferSelect;

export async function listTemplateSteps(): Promise<TemplateStep[]> {
  return db
    .select()
    .from(onboardingTemplateSteps)
    .orderBy(asc(onboardingTemplateSteps.position), asc(onboardingTemplateSteps.createdAt));
}

export interface TemplateStepInput {
  title: string;
  instructions: string | null;
  phase: string;
  responsibleRole: string;
  area: string;
  offsetDays: number;
  dependsOn: string[];
  clientVisible: boolean;
  requiresClientAction: boolean;
  clientInstructions: string | null;
}

/** Valida campos e dependências (existentes e sem ciclo). */
export async function validateTemplateStep(
  input: TemplateStepInput,
  stepId: string | null,
): Promise<string | null> {
  if (!input.title.trim()) return "O título da etapa é obrigatório.";
  if (input.title.length > 200) return "Título muito longo (máx. 200 caracteres).";
  if (!(ONBOARDING_PHASE as readonly string[]).includes(input.phase)) return "Fase inválida.";
  if (!(ONBOARDING_ROLE as readonly string[]).includes(input.responsibleRole)) {
    return "Responsável inválido.";
  }
  if (!(TASK_AREA as readonly string[]).includes(input.area)) return "Área inválida.";
  if (!Number.isInteger(input.offsetDays) || input.offsetDays < 0 || input.offsetDays > 365) {
    return "O prazo deve ser entre D+0 e D+365 dias úteis.";
  }
  if (input.requiresClientAction && !input.clientVisible) {
    return "Uma etapa que depende do cliente precisa estar visível no portal.";
  }

  const all = await listTemplateSteps();
  const ids = new Set(all.map((s) => s.id));
  if (stepId && input.dependsOn.includes(stepId)) {
    return "Uma etapa não pode depender dela mesma.";
  }
  if (input.dependsOn.some((d) => !ids.has(d))) return "Dependência inexistente.";

  // Ciclo: a partir das dependências novas, alguma chega de volta nesta etapa?
  if (stepId) {
    const graph = new Map(all.map((s) => [s.id, s.dependsOn]));
    graph.set(stepId, input.dependsOn);
    const seen = new Set<string>();
    const stack = [...input.dependsOn];
    while (stack.length) {
      const cur = stack.pop()!;
      if (cur === stepId) return "Essas dependências criariam um ciclo entre etapas.";
      if (seen.has(cur)) continue;
      seen.add(cur);
      stack.push(...(graph.get(cur) ?? []));
    }
  }
  return null;
}

export async function createTemplateStep(input: TemplateStepInput) {
  const [row] = await db
    .select({ max: sql<number>`coalesce(max(${onboardingTemplateSteps.position}), 0)::int` })
    .from(onboardingTemplateSteps);
  await db.insert(onboardingTemplateSteps).values({
    ...input,
    dependsOn: [...new Set(input.dependsOn)],
    position: (row?.max ?? 0) + 10,
  });
}

export async function updateTemplateStep(id: string, input: TemplateStepInput) {
  await db
    .update(onboardingTemplateSteps)
    .set({ ...input, dependsOn: [...new Set(input.dependsOn)], updatedAt: new Date() })
    .where(eq(onboardingTemplateSteps.id, id));
}

export async function setTemplateStepActive(id: string, isActive: boolean) {
  await db
    .update(onboardingTemplateSteps)
    .set({ isActive, updatedAt: new Date() })
    .where(eq(onboardingTemplateSteps.id, id));
}

export async function deleteTemplateStep(id: string) {
  await db.transaction(async (tx) => {
    await tx
      .update(onboardingTemplateSteps)
      .set({ dependsOn: sql`array_remove(${onboardingTemplateSteps.dependsOn}, ${id}::uuid)` })
      .where(sql`${id}::uuid = any(${onboardingTemplateSteps.dependsOn})`);
    await tx.delete(onboardingTemplateSteps).where(eq(onboardingTemplateSteps.id, id));
  });
}

/** Sobe/desce uma etapa na ordem (troca de posição com a vizinha). */
export async function moveTemplateStep(id: string, direction: "up" | "down") {
  const all = await listTemplateSteps();
  const i = all.findIndex((s) => s.id === id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= all.length) return;
  // Renumera tudo (10, 20, …) com o par trocado: imune a posições repetidas.
  const order = all.map((s) => s.id);
  [order[i], order[j]] = [order[j], order[i]];
  await db.transaction(async (tx) => {
    for (const [idx, stepId] of order.entries()) {
      await tx
        .update(onboardingTemplateSteps)
        .set({ position: (idx + 1) * 10 })
        .where(eq(onboardingTemplateSteps.id, stepId));
    }
  });
}

// ---------------------------------------------------------------------------
// Equipe do cliente → responsáveis
// ---------------------------------------------------------------------------

export interface ClientTeam {
  pm: string | null;
  cs: string[];
  gestor_trafego: string[];
}

export async function resolveClientTeam(clientId: string): Promise<ClientTeam> {
  const [client] = await db
    .select({ pmId: clients.pmId })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  const rows = await db
    .select({ userId: clientMembers.userId, roleKey: roles.key })
    .from(clientMembers)
    .innerJoin(users, eq(clientMembers.userId, users.id))
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(and(eq(clientMembers.clientId, clientId), eq(users.isActive, true)))
    .orderBy(asc(clientMembers.createdAt));
  const pick = (key: string) => [
    ...new Set(rows.filter((r) => r.roleKey === key).map((r) => r.userId)),
  ];
  return { pm: client?.pmId ?? null, cs: pick("cs"), gestor_trafego: pick("gestor_trafego") };
}

function assigneeFor(team: ClientTeam, role: OnboardingRole): string | null {
  if (role === "pm") return team.pm;
  return team[role][0] ?? null;
}

/** Cargos usados pelo modelo ativo que estão sem ninguém na Equipe do cliente. */
export async function missingRolesFor(clientId: string): Promise<string[]> {
  const [team, steps] = await Promise.all([
    resolveClientTeam(clientId),
    db
      .selectDistinct({ role: onboardingTemplateSteps.responsibleRole })
      .from(onboardingTemplateSteps)
      .where(eq(onboardingTemplateSteps.isActive, true)),
  ]);
  return steps
    .map((s) => s.role as OnboardingRole)
    .filter((r) => !assigneeFor(team, r))
    .map(roleLabel);
}

// ---------------------------------------------------------------------------
// Iniciar / excluir
// ---------------------------------------------------------------------------

/** Quem inicia um onboarding: admin, Head/CEO/COO, PM ou CS com acesso ao cliente. */
export async function canStartOnboarding(user: CurrentUser, clientId: string) {
  if (!user.isActive) return false;
  const allowed =
    user.isAdmin ||
    seesEverything(user) ||
    user.roleKeys.includes("pm") ||
    user.roleKeys.includes("cs");
  return allowed && (await canAccessClient(user, clientId));
}

export async function startOnboarding(
  clientId: string,
  d0: Date,
  userId: string,
): Promise<{ ok: true; created: number } | { ok: false; error: string }> {
  const [client] = await db
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (!client) return { ok: false, error: "Cliente não encontrado." };

  const template = (await listTemplateSteps()).filter((s) => s.isActive);
  if (template.length === 0) {
    return { ok: false, error: "O modelo de onboarding não tem etapas ativas." };
  }
  const team = await resolveClientTeam(clientId);

  // Ids novos já conhecidos: as dependências apontam para as etapas copiadas.
  const newId = new Map(template.map((s) => [s.id, crypto.randomUUID()]));
  const taskId = new Map(template.map((s) => [s.id, crypto.randomUUID()]));
  const due = new Map(template.map((s) => [s.id, businessDayAt(d0, s.offsetDays, DUE_HOUR)]));
  const dayStart = businessDayAt(d0, 0, START_HOUR);

  const assignees = new Map<string, number>();
  const result = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(clientOnboardings)
      .values({ clientId, startDate: d0, createdBy: userId })
      .onConflictDoNothing()
      .returning({ id: clientOnboardings.id });
    if (inserted.length === 0) return null;
    const onboardingId = inserted[0].id;

    const taskRows = template.map((s) => {
      const deps = s.dependsOn.filter((d) => newId.has(d));
      const dueAt = due.get(s.id)!;
      // Início: quando a última dependência vence (ou o D0); nunca depois do prazo.
      let start = deps.reduce(
        (acc, d) => (due.get(d)! > acc ? due.get(d)! : acc),
        dayStart,
      );
      if (start >= dueAt) start = businessDayAt(dueAt, 0, START_HOUR);
      const assigneeId = assigneeFor(team, s.responsibleRole as OnboardingRole);
      if (assigneeId) assignees.set(assigneeId, (assignees.get(assigneeId) ?? 0) + 1);
      return {
        id: taskId.get(s.id)!,
        title: s.title,
        objective: `Onboarding de ${client.name} — fase ${phaseLabel(s.phase)}`,
        briefing: s.instructions,
        assigneeId,
        createdBy: userId,
        clientId,
        area: s.area,
        startDate: start,
        dueDate: dueAt,
      };
    });
    await tx.insert(tasks).values(taskRows);

    await tx.insert(clientOnboardingSteps).values(
      template.map((s) => ({
        id: newId.get(s.id)!,
        onboardingId,
        taskId: taskId.get(s.id)!,
        title: s.title,
        phase: s.phase,
        responsibleRole: s.responsibleRole,
        position: s.position,
        dependsOn: s.dependsOn.filter((d) => newId.has(d)).map((d) => newId.get(d)!),
        clientVisible: s.clientVisible,
        requiresClientAction: s.requiresClientAction,
        clientInstructions: s.clientInstructions,
      })),
    );

    await tx.insert(taskActivity).values(
      taskRows.map((t) => ({
        taskId: t.id,
        userId,
        action: "criou",
        detail: "Tarefa gerada pelo onboarding do cliente",
      })),
    );
    return onboardingId;
  });

  if (!result) return { ok: false, error: "Este cliente já tem um onboarding." };

  for (const [assigneeId, n] of assignees) {
    if (assigneeId === userId) continue;
    await notifyUsers([assigneeId], {
      kind: "onboarding_iniciado",
      title: `Onboarding de ${client.name} iniciado`,
      body: `Você é responsável por ${n} etapa${n > 1 ? "s" : ""}.`,
      href: `/clientes/${clientId}/onboarding`,
    });
  }
  return { ok: true, created: template.length };
}

/** Exclui o onboarding e as tarefas geradas por ele (só admin). */
export async function deleteOnboarding(clientId: string) {
  await db.transaction(async (tx) => {
    const [ob] = await tx
      .select({ id: clientOnboardings.id })
      .from(clientOnboardings)
      .where(eq(clientOnboardings.clientId, clientId))
      .limit(1);
    if (!ob) return;
    const steps = await tx
      .select({ taskId: clientOnboardingSteps.taskId })
      .from(clientOnboardingSteps)
      .where(eq(clientOnboardingSteps.onboardingId, ob.id));
    const ids = steps.map((s) => s.taskId).filter((t): t is string => Boolean(t));
    await tx.delete(clientOnboardings).where(eq(clientOnboardings.id, ob.id));
    if (ids.length > 0) {
      await tx.delete(tasks).where(inArray(tasks.parentTaskId, ids));
      await tx.delete(tasks).where(inArray(tasks.id, ids));
    }
  });
}

// ---------------------------------------------------------------------------
// Leituras
// ---------------------------------------------------------------------------

const assignee = alias(users, "onboarding_assignee");

export interface OnboardingStepView {
  id: string;
  taskId: string | null;
  title: string;
  phase: string;
  responsibleRole: string;
  position: number;
  clientVisible: boolean;
  requiresClientAction: boolean;
  clientInstructions: string | null;
  /** Nulo = tarefa excluída (fora da contagem). */
  status: TaskStatus | null;
  dueDate: Date | null;
  assigneeName: string | null;
  overdue: boolean;
  /** Ids das etapas das quais esta depende. */
  dependsOn: string[];
  /** Títulos das dependências ainda não concluídas. */
  blockedBy: string[];
}

export interface OnboardingView {
  id: string;
  clientId: string;
  startDate: Date;
  status: string;
  completedAt: Date | null;
  steps: OnboardingStepView[];
  total: number;
  done: number;
  percent: number;
  currentPhase: string | null;
  overdue: number;
  waitingClient: number;
}

const isDone = (s: { taskId: string | null; status: string | null }) =>
  !s.taskId || s.status === "concluida";

async function loadSteps(onboardingIds: string[]) {
  if (onboardingIds.length === 0) return [];
  return db
    .select({
      id: clientOnboardingSteps.id,
      onboardingId: clientOnboardingSteps.onboardingId,
      taskId: clientOnboardingSteps.taskId,
      title: clientOnboardingSteps.title,
      phase: clientOnboardingSteps.phase,
      responsibleRole: clientOnboardingSteps.responsibleRole,
      position: clientOnboardingSteps.position,
      dependsOn: clientOnboardingSteps.dependsOn,
      clientVisible: clientOnboardingSteps.clientVisible,
      requiresClientAction: clientOnboardingSteps.requiresClientAction,
      clientInstructions: clientOnboardingSteps.clientInstructions,
      status: tasks.status,
      dueDate: tasks.dueDate,
      assigneeName: assignee.name,
    })
    .from(clientOnboardingSteps)
    .leftJoin(tasks, eq(clientOnboardingSteps.taskId, tasks.id))
    .leftJoin(assignee, eq(tasks.assigneeId, assignee.id))
    .where(inArray(clientOnboardingSteps.onboardingId, onboardingIds))
    .orderBy(asc(clientOnboardingSteps.position));
}

function buildView(
  ob: typeof clientOnboardings.$inferSelect,
  rows: Awaited<ReturnType<typeof loadSteps>>,
): OnboardingView {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const steps: OnboardingStepView[] = rows.map((r) => {
    const status = r.taskId ? (r.status as TaskStatus) : null;
    return {
      id: r.id,
      taskId: r.taskId,
      title: r.title,
      phase: r.phase,
      responsibleRole: r.responsibleRole,
      position: r.position,
      clientVisible: r.clientVisible,
      requiresClientAction: r.requiresClientAction,
      clientInstructions: r.clientInstructions,
      status,
      dueDate: r.dueDate,
      assigneeName: r.assigneeName,
      overdue: status ? isOverdue(r.dueDate, status) : false,
      dependsOn: r.dependsOn,
      blockedBy: r.dependsOn
        .map((d) => byId.get(d))
        .filter((d): d is NonNullable<typeof d> => Boolean(d) && !isDone(d!))
        .map((d) => d.title),
    };
  });
  const counted = steps.filter((s) => s.taskId);
  const done = counted.filter((s) => s.status === "concluida").length;
  const pending = counted.filter((s) => s.status !== "concluida");
  const currentPhase =
    pending
      .map((s) => s.phase)
      .sort(
        (a, b) =>
          (PHASE_META[a as keyof typeof PHASE_META]?.order ?? 99) -
          (PHASE_META[b as keyof typeof PHASE_META]?.order ?? 99),
      )[0] ?? null;
  return {
    id: ob.id,
    clientId: ob.clientId,
    startDate: ob.startDate,
    status: ob.status,
    completedAt: ob.completedAt,
    steps,
    total: counted.length,
    done,
    percent: counted.length ? Math.round((done / counted.length) * 100) : 100,
    currentPhase,
    overdue: steps.filter((s) => s.overdue).length,
    waitingClient: steps.filter((s) => s.status === "aguardando_cliente").length,
  };
}

export async function getOnboarding(clientId: string): Promise<OnboardingView | null> {
  const [ob] = await db
    .select()
    .from(clientOnboardings)
    .where(eq(clientOnboardings.clientId, clientId))
    .limit(1);
  if (!ob) return null;
  return buildView(ob, await loadSteps([ob.id]));
}

/** Onboardings dos clientes visíveis (painel), em andamento primeiro. */
export async function listOnboardings(clientIds: string[] | "all") {
  if (clientIds !== "all" && clientIds.length === 0) return [];
  const obs = await db
    .select({ ob: clientOnboardings, clientName: clients.name, pmName: users.name })
    .from(clientOnboardings)
    .innerJoin(clients, eq(clientOnboardings.clientId, clients.id))
    .leftJoin(users, eq(clients.pmId, users.id))
    .where(clientIds === "all" ? undefined : inArray(clientOnboardings.clientId, clientIds))
    .orderBy(asc(clientOnboardings.startDate));
  const rows = await loadSteps(obs.map((o) => o.ob.id));
  return obs
    .map((o) =>
      Object.assign(
        buildView(
          o.ob,
          rows.filter((r) => r.onboardingId === o.ob.id),
        ),
        { clientName: o.clientName, pmName: o.pmName },
      ),
    )
    .sort((a, b) => Number(a.status === "concluido") - Number(b.status === "concluido"));
}

/** Etapa de onboarding ligada a uma tarefa (para o detalhe da tarefa). */
export async function getStepForTask(taskId: string) {
  const [step] = await db
    .select({ id: clientOnboardingSteps.id, onboardingId: clientOnboardingSteps.onboardingId })
    .from(clientOnboardingSteps)
    .where(eq(clientOnboardingSteps.taskId, taskId))
    .limit(1);
  if (!step) return null;
  const [ob] = await db
    .select()
    .from(clientOnboardings)
    .where(eq(clientOnboardings.id, step.onboardingId))
    .limit(1);
  if (!ob) return null;
  const view = buildView(ob, await loadSteps([ob.id]));
  const mine = view.steps.find((s) => s.id === step.id)!;
  return { onboarding: view, step: mine };
}

/** Títulos das etapas que precisam ser concluídas antes desta tarefa. */
export async function pendingPrerequisites(taskId: string): Promise<string[]> {
  const found = await getStepForTask(taskId);
  return found?.step.blockedBy ?? [];
}

// ---------------------------------------------------------------------------
// Reação a mudanças de status das tarefas
// ---------------------------------------------------------------------------

/**
 * Chamado depois que uma tarefa muda de status: avisa quem foi liberado por
 * esta etapa e marca o onboarding como concluído (ou reaberto).
 */
export async function onTaskStatusChanged(taskId: string, next: TaskStatus) {
  const found = await getStepForTask(taskId);
  if (!found) return;
  const { onboarding, step } = found;

  const [client] = await db
    .select({ name: clients.name, pmId: clients.pmId })
    .from(clients)
    .where(eq(clients.id, onboarding.clientId))
    .limit(1);
  const clientName = client?.name ?? "cliente";

  if (next === "concluida") {
    // Etapas que dependiam desta e agora não têm mais pendências.
    const unlocked = onboarding.steps.filter(
      (s) =>
        s.taskId &&
        s.status === "a_fazer" &&
        s.dependsOn.includes(step.id) &&
        s.blockedBy.length === 0,
    );
    if (unlocked.length > 0) {
      const owners = await db
        .select({ id: tasks.id, assigneeId: tasks.assigneeId })
        .from(tasks)
        .where(inArray(tasks.id, unlocked.map((s) => s.taskId!)));
      for (const s of unlocked) {
        const owner = owners.find((o) => o.id === s.taskId)?.assigneeId;
        if (!owner) continue;
        await notifyUsers([owner], {
          kind: "onboarding_etapa_liberada",
          title: `Etapa liberada: ${s.title}`,
          body: `Onboarding de ${clientName}: "${step.title}" foi concluída.`,
          href: `/tarefas/${s.taskId}`,
        });
      }
    }
  }

  const allDone = onboarding.total > 0 && onboarding.done === onboarding.total;
  if (allDone) {
    const closed = await db
      .update(clientOnboardings)
      .set({ status: "concluido", completedAt: new Date() })
      .where(
        and(eq(clientOnboardings.id, onboarding.id), eq(clientOnboardings.status, "em_andamento")),
      )
      .returning({ id: clientOnboardings.id });
    if (closed.length > 0 && client?.pmId) {
      await notifyUsers([client.pmId], {
        kind: "onboarding_concluido",
        title: `Onboarding de ${clientName} concluído`,
        body: "Todas as etapas foram concluídas.",
        href: `/clientes/${onboarding.clientId}/onboarding`,
      });
    }
  } else if (onboarding.status === "concluido") {
    await db
      .update(clientOnboardings)
      .set({ status: "em_andamento", completedAt: null })
      .where(eq(clientOnboardings.id, onboarding.id));
  }
}

// ---------------------------------------------------------------------------
// Portal do cliente (somente leitura)
// ---------------------------------------------------------------------------

export async function hasOnboarding(clientId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: clientOnboardings.id })
    .from(clientOnboardings)
    .where(eq(clientOnboardings.clientId, clientId))
    .limit(1);
  return Boolean(row);
}

export async function getPortalOnboarding(clientId: string) {
  const view = await getOnboarding(clientId);
  if (!view) return null;
  const visible = view.steps.filter((s) => s.clientVisible && s.taskId);
  return {
    startDate: view.startDate,
    completed: view.status === "concluido",
    percent: view.percent,
    currentPhase: view.currentPhase,
    phases: ONBOARDING_PHASE.map((phase) => {
      const all = view.steps.filter((s) => s.phase === phase && s.taskId);
      return {
        phase,
        total: all.length,
        done: all.filter((s) => s.status === "concluida").length,
      };
    }).filter((p) => p.total > 0),
    steps: visible.map((s) => ({
      id: s.id,
      title: s.title,
      phase: s.phase,
      status: s.status,
    })),
    needsFromYou: visible
      // Só o que o cliente já pode fazer (sem etapa anterior pendente).
      .filter((s) => s.requiresClientAction && s.status !== "concluida" && s.blockedBy.length === 0)
      .map((s) => ({ id: s.id, title: s.title, instructions: s.clientInstructions })),
  };
}
