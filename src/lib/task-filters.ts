import { TASK_STATUS, TASK_AREA, type TaskStatus, type TaskArea } from "@/db/schema";

/**
 * Filtros das listas de tarefas (Minhas Tarefas, cliente, fila de área).
 * Vivem na URL (?situacao=...&responsavel=...) — dá para salvar/compartilhar
 * o link de uma visão filtrada. Sem I/O: usado no servidor e no cliente.
 */
export const SITUACOES = ["abertas", "atrasadas", "concluidas", "todas"] as const;
export type Situacao = (typeof SITUACOES)[number];

export const SITUACAO_LABEL: Record<Situacao, string> = {
  abertas: "Em aberto",
  atrasadas: "Atrasadas",
  concluidas: "Concluídas",
  todas: "Todas",
};

export const PRAZOS = ["hoje", "semana", "sem_prazo"] as const;
export type Prazo = (typeof PRAZOS)[number];

export const PRAZO_LABEL: Record<Prazo, string> = {
  hoje: "Vence até hoje",
  semana: "Vence em até 7 dias",
  sem_prazo: "Sem prazo",
};

/** Valores especiais de responsável/cliente. */
export const NONE = "nenhum";

export interface TaskFilters {
  situacao: Situacao;
  status?: TaskStatus;
  responsavel?: string; // id do usuário ou NONE
  cliente?: string; // id do cliente ou NONE (projeto interno)
  area?: TaskArea;
  prazo?: Prazo;
  q?: string;
}

type Params = Record<string, string | string[] | undefined>;

function one(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.trim() ? s.trim() : undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function idOrNone(v: string | undefined): string | undefined {
  if (!v) return undefined;
  return v === NONE || UUID.test(v) ? v : undefined;
}

export function parseTaskFilters(params: Params): TaskFilters {
  const situacao = one(params.situacao);
  const status = one(params.status);
  const area = one(params.area);
  const prazo = one(params.prazo);
  return {
    situacao: SITUACOES.includes(situacao as Situacao) ? (situacao as Situacao) : "abertas",
    status: TASK_STATUS.includes(status as TaskStatus) ? (status as TaskStatus) : undefined,
    responsavel: idOrNone(one(params.responsavel)),
    cliente: idOrNone(one(params.cliente)),
    area: TASK_AREA.includes(area as TaskArea) ? (area as TaskArea) : undefined,
    prazo: PRAZOS.includes(prazo as Prazo) ? (prazo as Prazo) : undefined,
    q: one(params.q)?.slice(0, 100),
  };
}

/** Algum filtro além do padrão ("em aberto") está ativo? */
export function hasActiveFilters(f: TaskFilters): boolean {
  return Boolean(
    f.situacao !== "abertas" || f.status || f.responsavel || f.cliente || f.area || f.prazo || f.q,
  );
}
