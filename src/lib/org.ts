import type { TaskArea } from "@/db/schema";

/**
 * Mapeamentos organizacionais entre cargos e áreas de trabalho.
 * Usados para escopo de visibilidade (§3.3) e roteamento de SOS ao Head.
 */

// Área "de origem" de cada cargo operador (a própria fila do operador).
export const OPERATOR_AREA: Record<string, TaskArea> = {
  gestor_trafego: "trafego",
  designer: "design",
  editor: "edicao",
  programador: "landing_page",
};

// Áreas que cada Head supervisiona (audita, recebe SOS, treina).
export const HEAD_AREAS: Record<string, TaskArea[]> = {
  head_trafego: ["trafego", "copy"],
  head_design: ["design", "edicao"],
  head_ia: ["ia"],
  head_programacao: ["landing_page"],
};

/** Áreas que um usuário (por seus cargos) supervisiona como Head. */
export function headAreasFor(roleKeys: string[]): TaskArea[] {
  const set = new Set<TaskArea>();
  for (const key of roleKeys) {
    for (const area of HEAD_AREAS[key] ?? []) set.add(area);
  }
  return [...set];
}

/** Áreas próprias de um usuário como operador. */
export function operatorAreasFor(roleKeys: string[]): TaskArea[] {
  const set = new Set<TaskArea>();
  for (const key of roleKeys) {
    const a = OPERATOR_AREA[key];
    if (a) set.add(a);
  }
  return [...set];
}

/** É Head de alguma área? */
export function isHead(roleKeys: string[]): boolean {
  return roleKeys.some((k) => k in HEAD_AREAS);
}
