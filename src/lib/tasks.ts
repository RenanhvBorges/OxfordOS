import type { TaskStatus, TaskArea, Recurrence } from "@/db/schema";

// Metadados de tarefa compartilhados entre servidor e cliente (sem I/O).

type BadgeColor = "slate" | "green" | "amber" | "red" | "brand" | "accent";

export const STATUS_META: Record<
  TaskStatus,
  { label: string; color: BadgeColor; order: number }
> = {
  a_fazer: { label: "A Fazer", color: "slate", order: 0 },
  em_execucao: { label: "Em Execução", color: "brand", order: 1 },
  em_aprovacao_cliente: {
    label: "Em Aprovação (Cliente)",
    color: "amber",
    order: 2,
  },
  aprovada: { label: "Aprovada", color: "green", order: 3 },
  reprovada: { label: "Reprovada", color: "red", order: 3 },
  concluida: { label: "Concluída", color: "green", order: 4 },
  bloqueada: { label: "Bloqueada", color: "red", order: 5 },
  aguardando_cliente: { label: "Aguardando cliente", color: "accent", order: 2 },
};

export const AREA_META: Record<TaskArea, { label: string }> = {
  trafego: { label: "Tráfego" },
  design: { label: "Design" },
  edicao: { label: "Edição" },
  copy: { label: "Copy" },
  landing_page: { label: "Landing Page" },
  ia: { label: "IA" },
  geral: { label: "Geral" },
};

export const RECURRENCE_META: Record<Recurrence, { label: string }> = {
  nenhuma: { label: "Sem recorrência" },
  diaria: { label: "Diária" },
  semanal: { label: "Semanal" },
  quinzenal: { label: "Quinzenal" },
  mensal: { label: "Mensal" },
};

/**
 * Máquina de estados (decisão D2). Retorna os próximos status válidos a partir
 * do atual, respeitando a flag de aprovação do cliente.
 */
export function allowedTransitions(
  current: TaskStatus,
  requiresClientApproval: boolean,
): TaskStatus[] {
  switch (current) {
    case "a_fazer":
      return ["em_execucao", "aguardando_cliente", "bloqueada"];
    case "em_execucao":
      return [
        requiresClientApproval ? "em_aprovacao_cliente" : "concluida",
        "aguardando_cliente",
        "bloqueada",
        "a_fazer",
      ];
    case "em_aprovacao_cliente":
      // No MVP, PM/admin registra a decisão até o Modo Cliente entrar (Fase 4).
      return ["aprovada", "reprovada", "em_execucao"];
    case "aprovada":
      return ["concluida", "em_execucao"];
    case "reprovada":
      return ["em_execucao"];
    case "concluida":
      return ["em_execucao"]; // reabrir
    case "bloqueada":
      return ["em_execucao", "a_fazer"];
    case "aguardando_cliente":
      return ["em_execucao", "a_fazer"];
    default:
      return [];
  }
}

/** Status considerados "abertos" (contam como pendência do responsável). */
export const OPEN_STATUSES: TaskStatus[] = [
  "a_fazer",
  "em_execucao",
  "em_aprovacao_cliente",
  "aprovada",
  "reprovada",
  "bloqueada",
  "aguardando_cliente",
];

export function isOverdue(dueDate: Date | null, status: TaskStatus): boolean {
  if (!dueDate) return false;
  // Aguardando o cliente: o relógio da Oxford está parado.
  if (status === "concluida" || status === "aguardando_cliente") return false;
  return dueDate.getTime() < Date.now();
}

/** Próximo prazo de uma série recorrente (decisão D6). */
export function nextDue(date: Date, recurrence: Recurrence): Date {
  const d = new Date(date);
  switch (recurrence) {
    case "diaria":
      d.setDate(d.getDate() + 1);
      break;
    case "semanal":
      d.setDate(d.getDate() + 7);
      break;
    case "quinzenal":
      d.setDate(d.getDate() + 14);
      break;
    case "mensal":
      d.setMonth(d.getMonth() + 1);
      break;
    case "nenhuma":
    default:
      break;
  }
  return d;
}
