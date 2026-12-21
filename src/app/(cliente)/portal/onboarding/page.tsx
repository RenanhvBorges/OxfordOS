import { redirect } from "next/navigation";
import { getCurrentClient } from "@/lib/client-auth";
import { getPortalOnboarding } from "@/lib/onboarding-service";
import { PHASE_META, phaseLabel, portalStepStatus } from "@/lib/onboarding-meta";
import { TZ } from "@/lib/dates";
import { Badge, Card } from "@/components/ui";

const fmtDay = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "long",
  year: "numeric",
  timeZone: TZ,
});

/** Acompanhamento do onboarding pelo cliente (somente leitura). */
export default async function PortalOnboardingPage() {
  const client = await getCurrentClient();
  if (!client) redirect("/portal/login");

  const ob = await getPortalOnboarding(client.organizationId, client.clientId);

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-xs text-ink-400">Começo da parceria</p>
        <h1 className="mt-1 font-display text-3xl text-ink-950">Onboarding</h1>
        <p className="mt-1 text-sm text-ink-500">
          {ob
            ? `Acompanhe as etapas de implantação da Oxford, iniciadas em ${fmtDay.format(ob.startDate)}.`
            : "Acompanhe aqui as etapas de implantação da Oxford."}
        </p>
      </div>

      {!ob ? (
        <Card className="p-10 text-center text-sm text-ink-500">
          O seu onboarding ainda não foi iniciado.
        </Card>
      ) : (
        <>
          <Card className="p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-medium text-ink-900">
                {ob.completed
                  ? "Onboarding concluído"
                  : `Etapa atual: ${ob.currentPhase ? phaseLabel(ob.currentPhase) : "—"}`}
              </p>
              <p className="text-sm text-ink-500">{ob.percent}% concluído</p>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink-100">
              <div
                className={`h-full rounded-full ${ob.completed ? "bg-success" : "bg-brand-500"}`}
                style={{ width: `${ob.percent}%` }}
              />
            </div>
            <ol className="mt-4 grid gap-2 sm:grid-cols-3">
              {ob.phases.map((p) => {
                const done = p.done === p.total;
                const current = !done && p.phase === ob.currentPhase;
                return (
                  <li
                    key={p.phase}
                    className={`rounded-lg border px-3 py-2 text-xs ${
                      done
                        ? "border-success/30 bg-success-bg text-success"
                        : current
                          ? "border-brand-500 bg-brand-50 text-brand-700"
                          : "border-ink-200 text-ink-500"
                    }`}
                  >
                    <span className="font-semibold">{PHASE_META[p.phase].label}</span>{" "}
                    {done ? "· concluída" : `· ${p.done}/${p.total}`}
                  </li>
                );
              })}
            </ol>
          </Card>

          {ob.needsFromYou.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-ink-700">
                O que precisamos de você
              </h2>
              <Card className="divide-y divide-ink-100 border-warning/40 p-0">
                {ob.needsFromYou.map((n) => (
                  <div key={n.id} className="p-5">
                    <p className="text-sm font-medium text-ink-900">{n.title}</p>
                    {n.instructions && (
                      <p className="mt-1 whitespace-pre-line text-sm text-ink-600">
                        {n.instructions}
                      </p>
                    )}
                  </div>
                ))}
              </Card>
              <p className="mt-2 text-xs text-ink-500">
                Dúvidas ou algo para enviar? Abra um chamado na aba Chamados.
              </p>
            </section>
          )}

          {ob.steps.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-ink-700">Etapas</h2>
              <Card className="divide-y divide-ink-100 p-0">
                {ob.steps.map((s) => {
                  const st = portalStepStatus(s.status);
                  return (
                    <div key={s.id} className="flex items-start justify-between gap-4 p-4">
                      <div className="min-w-0">
                        <p className="text-sm text-ink-900">{s.title}</p>
                        <p className="mt-0.5 text-xs text-ink-500">{phaseLabel(s.phase)}</p>
                      </div>
                      <Badge color={st.color}>{st.label}</Badge>
                    </div>
                  );
                })}
              </Card>
            </section>
          )}
        </>
      )}
    </div>
  );
}
