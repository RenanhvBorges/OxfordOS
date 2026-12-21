/**
 * Interruptores dos agentes (PRD §12.4), sem dependências de tela: os serviços
 * (crons, executor, ferramentas) importam daqui, e `access.ts` reexporta para as
 * páginas. Separado para os serviços não puxarem `next/navigation` (testes).
 */

/** Sem AGENTS_ENABLED=true, o módulo inteiro fica desligado. */
export function agentsEnabled(): boolean {
  return process.env.AGENTS_ENABLED === "true";
}

/**
 * Interruptor das AÇÕES de escrita dos agentes nas plataformas de anúncio (PRD §12.3).
 * Separado de AGENTS_ENABLED e desligado por padrão: subir o código não liga escrita sozinho.
 */
export function actionsEnabled(): boolean {
  return agentsEnabled() && process.env.AGENTS_ACTIONS_ENABLED === "true";
}
