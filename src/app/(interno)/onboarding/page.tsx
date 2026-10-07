import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, can } from "@/lib/session";
import { visibleClientIdsFor } from "@/lib/scope";
import { listOnboardings } from "@/lib/onboarding-service";
import { phaseLabel } from "@/lib/onboarding-meta";
import { TZ } from "@/lib/dates";
import { Badge, Card } from "@/components/ui";

const fmtDay = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: TZ });

/** Painel de onboardings: progresso, fase atual, atrasos e travas no cliente. */
export default async function OnboardingPanelPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user, "clientes.ver")) redirect("/");

  const list = await listOnboardings(await visibleClientIdsFor(user));
  const active = list.filter((o) => o.status !== "concluido");
  const finished = list.filter((o) => o.status === "concluido");

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-xs text-ink-400">Clientes</p>
        <h1 className="mt-1 font-display text-4xl text-ink-950">Onboarding</h1>
        <p className="mt-1 text-sm text-ink-500">
          Onboardings em andamento: onde cada cliente está e o que está travado. Para iniciar um
          novo, abra o cliente e clique em “Onboarding”.
        </p>
      </div>

      {list.length === 0 ? (
        <Card className="p-10 text-center text-sm text-ink-500">
          Nenhum onboarding iniciado ainda.
        </Card>
      ) : (
        <>
          <Section title="Em andamento" items={active} empty="Nenhum onboarding em andamento." />
          {finished.length > 0 && <Section title="Concluídos" items={finished} />}
        </>
      )}
    </div>
  );
}

function Section({
  title,
  items,
  empty,
}: {
  title: string;
  items: Awaited<ReturnType<typeof listOnboardings>>;
  empty?: string;
}) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-ink-700">
        {title} <span className="font-normal text-ink-400">{items.length}</span>
      </h2>
      {items.length === 0 ? (
        <Card className="p-6 text-center text-sm text-ink-500">{empty}</Card>
      ) : (
        <Card className="divide-y divide-ink-100 p-0">
          {items.map((o) => {
            const finished = o.status === "concluido";
            return (
              <Link
                key={o.id}
                href={`/clientes/${o.clientId}/onboarding`}
                className="block p-4 transition-colors hover:bg-ink-50"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-ink-900">{o.clientName}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {o.overdue > 0 && (
                      <Badge color="red">
                        {o.overdue} atrasada{o.overdue > 1 ? "s" : ""}
                      </Badge>
                    )}
                    {o.waitingClient > 0 && (
                      <Badge color="accent">{o.waitingClient} aguardando cliente</Badge>
                    )}
                    <Badge color={finished ? "green" : "brand"}>
                      {finished
                        ? "Concluído"
                        : o.currentPhase
                          ? phaseLabel(o.currentPhase)
                          : "—"}
                    </Badge>
                  </div>
                </div>
                <p className="mt-0.5 text-xs text-ink-500">
                  PM: {o.pmName ?? "—"} · D0 {fmtDay.format(o.startDate)} · {o.done}/{o.total}{" "}
                  etapas
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-100">
                  <div
                    className={`h-full rounded-full ${finished ? "bg-success" : "bg-brand-500"}`}
                    style={{ width: `${o.percent}%` }}
                  />
                </div>
              </Link>
            );
          })}
        </Card>
      )}
    </section>
  );
}
