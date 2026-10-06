import { TICKET_CATEGORY, type TicketCategory, type TicketStatus } from "@/db/schema";

// Rótulos dos chamados (sem I/O: usado no servidor e nos componentes de cliente).

export const CATEGORY_LABEL: Record<TicketCategory, string> = {
  campanhas: "Campanhas",
  criativos: "Criativos",
  relatorios: "Relatórios e dados",
  acessos: "Acessos e ferramentas",
  outro: "Outro",
};

export const STATUS_LABEL: Record<TicketStatus, string> = {
  aberto: "Aguardando a Oxford",
  respondido: "Respondido",
  encerrado: "Encerrado",
};

export const STATUS_COLOR: Record<TicketStatus, "amber" | "green" | "slate"> = {
  aberto: "amber",
  respondido: "green",
  encerrado: "slate",
};

export function parseCategory(v: string): TicketCategory {
  return (TICKET_CATEGORY as readonly string[]).includes(v) ? (v as TicketCategory) : "outro";
}
