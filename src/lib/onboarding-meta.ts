import type { OnboardingPhase, OnboardingRole, TaskStatus } from "@/db/schema";

// Rótulos do onboarding compartilhados entre servidor e cliente (sem I/O).

export const PHASE_META: Record<OnboardingPhase, { label: string; order: number }> = {
  kickoff: { label: "Kickoff", order: 0 },
  acessos: { label: "Acessos", order: 1 },
  diagnostico: { label: "Diagnóstico", order: 2 },
  estrategia: { label: "Estratégia", order: 3 },
  partida: { label: "Partida", order: 4 },
  encerramento: { label: "Encerramento", order: 5 },
};

export const ROLE_META: Record<OnboardingRole, { label: string }> = {
  cs: { label: "CS" },
  pm: { label: "PM" },
  gestor_trafego: { label: "Gestor de Tráfego" },
};

export function phaseLabel(phase: string): string {
  return PHASE_META[phase as OnboardingPhase]?.label ?? phase;
}

export function roleLabel(role: string): string {
  return ROLE_META[role as OnboardingRole]?.label ?? role;
}

/** Como o cliente enxerga o status da etapa no portal (sem jargão interno). */
export function portalStepStatus(status: TaskStatus | null): {
  label: string;
  color: "slate" | "green" | "amber" | "brand";
} {
  switch (status) {
    case null:
    case "concluida":
      return { label: "Concluída", color: "green" };
    case "aguardando_cliente":
      return { label: "Aguardando você", color: "amber" };
    case "a_fazer":
      return { label: "A fazer", color: "slate" };
    default:
      return { label: "Em andamento", color: "brand" };
  }
}
