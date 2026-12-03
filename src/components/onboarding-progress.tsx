import type { OnboardingView } from "@/lib/onboarding-service";
import { phaseLabel } from "@/lib/onboarding-meta";
import { Card } from "@/components/ui";

/** Resumo do onboarding: barra de progresso, fase atual e pendências. */
export function OnboardingProgress({ onboarding }: { onboarding: OnboardingView }) {
  const finished = onboarding.status === "concluido";
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-ink-900">
          {finished
            ? "Onboarding concluído"
            : `Fase atual: ${onboarding.currentPhase ? phaseLabel(onboarding.currentPhase) : "—"}`}
        </p>
        <p className="text-sm text-ink-500">
          {onboarding.done}/{onboarding.total} etapas · {onboarding.percent}%
        </p>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink-100">
        <div
          className={`h-full rounded-full ${finished ? "bg-success" : "bg-brand-500"}`}
          style={{ width: `${onboarding.percent}%` }}
        />
      </div>
      {(onboarding.overdue > 0 || onboarding.waitingClient > 0) && (
        <p className="mt-3 flex flex-wrap gap-4 text-xs">
          {onboarding.overdue > 0 && (
            <span className="font-medium text-danger">
              {onboarding.overdue} etapa{onboarding.overdue > 1 ? "s" : ""} atrasada
              {onboarding.overdue > 1 ? "s" : ""}
            </span>
          )}
          {onboarding.waitingClient > 0 && (
            <span className="font-medium text-accent-700">
              {onboarding.waitingClient} aguardando o cliente
            </span>
          )}
        </p>
      )}
    </Card>
  );
}
