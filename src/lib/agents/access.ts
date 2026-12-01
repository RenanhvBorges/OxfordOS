import "server-only";
import { can, getCurrentUser, type CurrentUser } from "@/lib/session";

/**
 * Interruptor geral (PRD §12.4): sem AGENTS_ENABLED=true, o módulo inteiro
 * fica desligado (menu some, telas e ações recusam) e nada mais muda.
 */
export function agentsEnabled(): boolean {
  return process.env.AGENTS_ENABLED === "true";
}

export function canUseAgents(user: CurrentUser | null): boolean {
  return agentsEnabled() && can(user, "agentes.gerenciar");
}

/** Para Server Actions: devolve o usuário ou uma mensagem de erro legível. */
export async function agentsUserOrError(): Promise<
  { ok: true; user: CurrentUser } | { ok: false; error: string }
> {
  if (!agentsEnabled()) return { ok: false, error: "Os agentes de IA estão desligados." };
  const user = await getCurrentUser();
  if (!user || !user.isActive) return { ok: false, error: "Sessão expirada. Entre novamente." };
  if (!can(user, "agentes.gerenciar")) {
    return { ok: false, error: "Você não tem permissão para usar agentes." };
  }
  return { ok: true, user };
}
