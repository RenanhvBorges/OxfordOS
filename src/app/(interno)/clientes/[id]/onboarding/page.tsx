import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { withTenant } from "@/lib/db/tenant";
import { clients } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { getCurrentUser, can } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import {
  canStartOnboarding,
  getOnboarding,
  missingRolesFor,
} from "@/lib/onboarding-service";
import { ONBOARDING_PHASE, type TaskStatus } from "@/db/schema";
import { PHASE_META, phaseLabel, roleLabel } from "@/lib/onboarding-meta";
import { STATUS_META } from "@/lib/tasks";
import { toLocalDay, TZ } from "@/lib/dates";
import { Badge, Card } from "@/components/ui";
import { OnboardingProgress } from "@/components/onboarding-progress";
import { DeleteOnboarding, StartOnboarding } from "./onboarding-controls";

const fmtDay = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: TZ });

export default async function ClientOnboardingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user, "clientes.ver")) redirect("/");
  if (!(await canAccessClient(user, id))) redirect("/clientes");

  const orgId = user.organizationId;
  const [client] = await withTenant(orgId, (tx) =>
    tx
      .select({ id: clients.id, name: clients.name })
      .from(clients)
      .where(and(eq(clients.id, id), eq(clients.organizationId, orgId)))
      .limit(1),
  );
  if (!client) notFound();

  const onboarding = await getOnboarding(id);
  const [canStart, missing] = onboarding
    ? [false, []]
    : await Promise.all([canStartOnboarding(user, id), missingRolesFor(id)]);

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/clientes/${id}`} className="text-sm text-brand-600 hover:underline">
          ← {client.name}
        </Link>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow text-xs text-ink-400">Onboarding</p>
            <h1 className="mt-1 font-display text-4xl text-ink-950">{client.name}</h1>
            {onboarding && (
              <p className="mt-1 text-sm text-ink-500">
                D0: {fmtDay.format(onboarding.startDate)}
                {onboarding.status === "concluido" && onboarding.completedAt
                  ? ` · concluído em ${fmtDay.format(onboarding.completedAt)}`
                  : ""}
              </p>
            )}
          </div>
          {onboarding && user.isAdmin && <DeleteOnboarding clientId={id} />}
        </div>
      </div>

      {!onboarding ? (
        canStart ? (
          <StartOnboarding
            clientId={id}
            today={toLocalDay(new Date())}
            missingRoles={missing}
          />
        ) : (
          <Card className="p-10 text-center text-sm text-ink-500">
            O onboarding deste cliente ainda não foi iniciado.
          </Card>
        )
      ) : (
        <>
          <OnboardingProgress onboarding={onboarding} />

          {ONBOARDING_PHASE.map((phase) => {
            const steps = onboarding.steps.filter((s) => s.phase === phase && s.taskId);
            if (steps.length === 0) return null;
            const done = steps.filter((s) => s.status === "concluida").length;
            return (
              <section key={phase}>
                <h2 className="mb-2 text-sm font-semibold text-ink-700">
                  {PHASE_META[phase].label}{" "}
                  <span className="font-normal text-ink-400">
                    {done}/{steps.length}
                  </span>
                </h2>
                <Card className="divide-y divide-ink-100 p-0">
                  {steps.map((s) => {
                    const meta = STATUS_META[s.status as TaskStatus];
                    return (
                      <Link
                        key={s.id}
                        href={`/tarefas/${s.taskId}`}
                        className="flex flex-wrap items-start justify-between gap-3 p-4 transition-colors hover:bg-ink-50"
                      >
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm font-medium ${s.status === "concluida" ? "text-ink-400 line-through" : "text-ink-900"}`}
                          >
                            {s.title}
                          </p>
                          <p className="mt-0.5 text-xs text-ink-500">
                            {roleLabel(s.responsibleRole)}: {s.assigneeName ?? "— sem responsável —"}
                            {s.dueDate ? ` · prazo ${fmtDay.format(s.dueDate)}` : ""}
                          </p>
                          {s.blockedBy.length > 0 && s.status !== "concluida" && (
                            <p className="mt-1 text-xs text-ink-500">
                              Aguardando: {s.blockedBy.join("; ")}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-1.5">
                          {s.requiresClientAction && <Badge color="amber">Depende do cliente</Badge>}
                          {s.clientVisible && !s.requiresClientAction && (
                            <Badge>No portal</Badge>
                          )}
                          {s.overdue && <Badge color="red">Atrasada</Badge>}
                          <Badge color={meta?.color ?? "slate"}>{meta?.label ?? s.status}</Badge>
                        </div>
                      </Link>
                    );
                  })}
                </Card>
              </section>
            );
          })}

          {onboarding.steps.some((s) => !s.taskId) && (
            <p className="text-xs text-ink-400">
              Etapas cujas tarefas foram excluídas não entram na contagem:{" "}
              {onboarding.steps
                .filter((s) => !s.taskId)
                .map((s) => `${s.title} (${phaseLabel(s.phase)})`)
                .join("; ")}
              .
            </p>
          )}
        </>
      )}
    </div>
  );
}
