import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser, can } from "@/lib/session";
import { getTaskDetail } from "@/lib/task-service";
import {
  canViewTask,
  canMutateTask,
  canReassignTask,
  canDeleteTask,
  visibleClientIdsFor,
} from "@/lib/scope";
import { listSosForTask } from "@/lib/head-service";
import { getStepForTask } from "@/lib/onboarding-service";
import { phaseLabel } from "@/lib/onboarding-meta";
import { listDeliverablesForTask } from "@/lib/deliverable-service";
import { tenantDb } from "@/lib/tenant-context";
import { aiAgents, deliverableLinks } from "@/db/schema";
import { eq, inArray } from "drizzle-orm";
import { listActiveUsers, listClients } from "@/lib/queries";
import { Badge } from "@/components/ui";
import { toLocalInput, TZ } from "@/lib/dates";
import { STATUS_META, AREA_META, RECURRENCE_META, isOverdue } from "@/lib/tasks";
import type { TaskStatus, TaskArea, Recurrence } from "@/db/schema";
import { listAssignableAgents } from "@/lib/agents/task-assign";
import { TaskDetailClient } from "./task-detail-client";
import type { TaskCardData } from "@/components/task-card";
import type { TaskDefaults } from "@/components/task-form";


// "Executar agora" do agente roda dentro da action desta página e pode levar dezenas de segundos.
export const maxDuration = 120;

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

  // Visibilidade por cargo (§3.3): fora do escopo, a tarefa "não existe".
  if (!(await canViewTask(user, full))) notFound();

  const [canMutate, canReassign, canDelete] = await Promise.all([
    canMutateTask(user, full),
    canReassignTask(user, full),
    canDeleteTask(user, full),
  ]);

  const [allClients, visibleIds, users, sos, deliverables, onboardingStep] = await Promise.all([
    listClients(),
    visibleClientIdsFor(user),
    listActiveUsers(),
    listSosForTask(id),
    listDeliverablesForTask(id),
    getStepForTask(id),
  ]);

  // Agentes do seletor: os do usuário + o responsável atual (mesmo sendo de outra pessoa).
  const assignable = await listAssignableAgents(user);
  const currentAgentId = full.assigneeAgentId;
  const [currentAgent] = currentAgentId
    ? await tenantDb((tx) => tx
        .select({ id: aiAgents.id, name: aiAgents.name, ownerId: aiAgents.ownerId })
        .from(aiAgents)
        .where(eq(aiAgents.id, currentAgentId))
        .limit(1))
    : [];
  const agents = [...assignable];
  if (currentAgent && !agents.some((a) => a.id === currentAgent.id)) {
    agents.push({ id: currentAgent.id, name: currentAgent.name });
  }
  const agentInfo = currentAgent
    ? {
        name: currentAgent.name,
        startedAt: full.agentStartedAt ? full.agentStartedAt.toISOString() : null,
        canRerun:
          currentAgent.ownerId === user.id && (status === "a_fazer" || status === "em_execucao"),
      }
    : null;

  // Seletor de cliente: só os visíveis (+ o cliente atual da tarefa).
  const clients = allClients.filter(
    (c) => visibleIds === "all" || visibleIds.includes(c.id) || c.id === full.clientId,
  );

  // Links dos entregáveis (para exibir na tarefa).
  const delivIds = deliverables.map((d) => d.id);
  const delivLinks =
    delivIds.length > 0
      ? await tenantDb((tx) => tx
          .select()
          .from(deliverableLinks)
          .where(inArray(deliverableLinks.deliverableId, delivIds)))
      : [];
  const linksByDeliv = new Map<string, { url: string; title: string | null }[]>();
  for (const l of delivLinks) {
    const arr = linksByDeliv.get(l.deliverableId) ?? [];
    arr.push({ url: l.url, title: l.title });
    linksByDeliv.set(l.deliverableId, arr);
  }

  const defaults: TaskDefaults = {
    title: full.title,
    description: full.description,
    objective: full.objective,
    assigneeId: full.assigneeId,
    assigneeAgentId: full.assigneeAgentId,
    clientId: full.clientId,
    area: full.area,
    platform: full.platform,
    startDate: toLocalInput(full.startDate),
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
          full.startDate
            ? `Início ${new Intl.DateTimeFormat("pt-BR", {
                day: "2-digit",
                month: "short",
                timeZone: TZ,
              }).format(full.startDate)}`
            : null,
          full.dueDate
            ? new Intl.DateTimeFormat("pt-BR", {
                day: "2-digit",
                month: "long",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                timeZone: TZ,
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
          ← Tarefas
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

      {onboardingStep && (
        <div className="rounded-xl border border-brand-100 bg-brand-50 p-4 text-sm text-brand-800">
          <p>
            Etapa do{" "}
            <Link
              href={`/clientes/${onboardingStep.onboarding.clientId}/onboarding`}
              className="font-medium underline"
            >
              onboarding de {task.clientName ?? "cliente"}
            </Link>{" "}
            · fase {phaseLabel(onboardingStep.step.phase)}
            {onboardingStep.step.requiresClientAction && " · depende de uma ação do cliente"}
          </p>
          {onboardingStep.step.blockedBy.length > 0 && status !== "concluida" && (
            <p className="mt-1">
              Só começa depois de: <strong>{onboardingStep.step.blockedBy.join("; ")}</strong>.
            </p>
          )}
          {status === "aguardando_cliente" && (
            <p className="mt-1">
              Aguardando o cliente: o prazo fica parado e anda o mesmo tanto quando a tarefa
              voltar para execução.
            </p>
          )}
        </div>
      )}
      {!onboardingStep && status === "aguardando_cliente" && (
        <div className="rounded-xl border border-brand-100 bg-brand-50 p-4 text-sm text-brand-800">
          Aguardando o cliente: o prazo fica parado e anda o mesmo tanto quando a tarefa voltar
          para execução.
        </div>
      )}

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
        agents={agents}
        agentInfo={agentInfo}
        canMutate={canMutate}
        canReassign={canReassign}
        canDelete={canDelete}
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
        hasClient={Boolean(full.clientId)}
        canCreateDeliverable={can(user, "entregaveis.criar")}
        canSendDeliverable={can(user, "entregaveis.enviar_cliente") || user.isAdmin}
        deliverables={deliverables.map((d) => ({
          id: d.id,
          title: d.title,
          description: d.description,
          status: d.status,
          links: linksByDeliv.get(d.id) ?? [],
        }))}
      />
    </div>
  );
}
