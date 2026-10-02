import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { taskScopeCondition } from "@/lib/scope";
import { listTasksForGantt } from "@/lib/task-service";
import { listActiveUsers, listClients } from "@/lib/queries";
import { parseTaskFilters } from "@/lib/task-filters";
import { STATUS_META, AREA_META, isOverdue } from "@/lib/tasks";
import { toLocalDay, TZ } from "@/lib/dates";
import { TaskFilterBar } from "@/components/task-filter-bar";
import { Card } from "@/components/ui";
import type { TaskStatus, TaskArea } from "@/db/schema";

/**
 * Cronograma (Gantt) do time interno: cada tarefa é uma barra do início ao
 * prazo. Respeita a mesma visibilidade por cargo das demais telas.
 */

const DAY = 24 * 60 * 60 * 1000;
const WEEK_OPTIONS = [2, 4, 6, 8, 12] as const;
const GROUPS = { cliente: "Cliente", responsavel: "Responsável", area: "Área" } as const;
type Group = keyof typeof GROUPS;

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Dia (yyyy-MM-dd, Brasília) → meia-noite de Brasília como Date. */
function dayStart(day: string): Date {
  return new Date(`${day}T00:00:00-03:00`);
}

/** Segunda-feira da semana de `day`. */
function mondayOf(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // 0 = segunda
  return new Date(d.getTime() - dow * DAY).toISOString().slice(0, 10);
}

function addDays(day: string, n: number): string {
  return new Date(new Date(`${day}T12:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
}

/** Cor da barra por situação (atrasada sempre em vermelho). */
function barClass(status: TaskStatus, overdue: boolean): string {
  if (status === "concluida") return "bg-success/80 text-white";
  if (overdue) return "bg-danger text-white";
  switch (status) {
    case "em_execucao":
      return "bg-brand-500 text-white";
    case "em_aprovacao_cliente":
    case "aprovada":
      return "bg-warning text-white";
    case "reprovada":
    case "bloqueada":
      return "bg-white text-danger ring-2 ring-inset ring-danger";
    default:
      return "bg-ink-300 text-ink-900";
  }
}

const fmtDay = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: TZ });
const fmtDateTime = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: TZ,
});

export default async function CronogramaPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const params = await searchParams;
  const filters = parseTaskFilters(params);
  const today = toLocalDay(new Date());

  const weeksParam = Number(one(params.semanas));
  const weeks = (WEEK_OPTIONS as readonly number[]).includes(weeksParam) ? weeksParam : 6;
  const inicioParam = one(params.inicio);
  const firstDay = mondayOf(
    inicioParam && /^\d{4}-\d{2}-\d{2}$/.test(inicioParam) ? inicioParam : addDays(today, -7),
  );
  const totalDays = weeks * 7;
  const lastDayExclusive = addDays(firstDay, totalDays);
  const from = dayStart(firstDay);
  const to = dayStart(lastDayExclusive);
  const groupParam = one(params.agrupar);
  const group: Group = groupParam && groupParam in GROUPS ? (groupParam as Group) : "cliente";

  const [rows, users, clients] = await Promise.all([
    taskScopeCondition(user).then((scope) => listTasksForGantt(scope, filters, from, to)),
    listActiveUsers(),
    listClients(),
  ]);

  // Posição de cada barra na grade de dias.
  const items = rows.map((t) => {
    const status = t.status as TaskStatus;
    const due = t.dueDate;
    const start =
      t.startDate ?? (due && t.createdAt < due ? t.createdAt : (due ?? t.createdAt));
    const end = due ?? start;
    const startIdx = Math.round((dayStart(toLocalDay(start)).getTime() - from.getTime()) / DAY);
    const endIdx = Math.round((dayStart(toLocalDay(end)).getTime() - from.getTime()) / DAY);
    const s = Math.max(0, startIdx);
    const e = Math.min(totalDays - 1, endIdx);
    return {
      ...t,
      status,
      overdue: isOverdue(due, status),
      estimatedStart: !t.startDate,
      col: s,
      span: Math.max(1, e - s + 1),
      clippedLeft: startIdx < 0,
      clippedRight: endIdx > totalDays - 1,
      start,
      end,
    };
  });

  const groupKey = (t: (typeof items)[number]) =>
    group === "cliente"
      ? (t.clientName ?? "Projetos internos")
      : group === "responsavel"
        ? (t.assigneeName ?? "Sem responsável")
        : (AREA_META[t.area as TaskArea]?.label ?? t.area);
  const groups = new Map<string, typeof items>();
  for (const t of items) {
    const k = groupKey(t);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(t);
  }
  const orderedGroups = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));

  const days = Array.from({ length: totalDays }, (_, i) => addDays(firstDay, i));
  const todayIdx = days.indexOf(today);
  const dayWidth = weeks <= 4 ? 36 : weeks <= 8 ? 26 : 18;
  const gridWidth = totalDays * dayWidth;
  const gridCols = { gridTemplateColumns: `repeat(${totalDays}, ${dayWidth}px)` };

  const link = (overrides: Record<string, string | null>) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      const val = one(v);
      if (val) next.set(k, val);
    }
    for (const [k, v] of Object.entries(overrides)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    return qs ? `/cronograma?${qs}` : "/cronograma";
  };

  const segCls = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
      active ? "bg-brand-500 text-white" : "text-ink-600 hover:bg-ink-100"
    }`;

  return (
    <div className="space-y-5">
      <div>
        <p className="eyebrow text-xs text-ink-400">Planejamento</p>
        <h1 className="mt-1 font-display text-4xl text-ink-950">Cronograma</h1>
        <p className="mt-1 text-sm text-ink-500">
          Cada barra vai do início ao prazo da tarefa. Tarefas sem data de
          início usam a data de criação (barra tracejada).
        </p>
      </div>

      <TaskFilterBar
        users={users.map((u) => ({ id: u.id, name: u.name }))}
        clients={clients.map((c) => ({ id: c.id, name: c.name }))}
        resultCount={items.length}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Link href={link({ inicio: addDays(firstDay, -7 * Math.max(1, Math.floor(weeks / 2))) })} className={segCls(false)} aria-label="Período anterior">
            ←
          </Link>
          <Link href={link({ inicio: null })} className={segCls(false)}>
            Hoje
          </Link>
          <Link href={link({ inicio: addDays(firstDay, 7 * Math.max(1, Math.floor(weeks / 2))) })} className={segCls(false)} aria-label="Próximo período">
            →
          </Link>
          <span className="ml-2 text-sm text-ink-500">
            {fmtDay.format(from)} – {fmtDay.format(new Date(to.getTime() - DAY))}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <span className="mr-1 text-xs text-ink-400">Semanas</span>
            {WEEK_OPTIONS.map((w) => (
              <Link key={w} href={link({ semanas: String(w) })} className={segCls(w === weeks)}>
                {w}
              </Link>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <span className="mr-1 text-xs text-ink-400">Agrupar por</span>
            {(Object.keys(GROUPS) as Group[]).map((g) => (
              <Link key={g} href={link({ agrupar: g })} className={segCls(g === group)}>
                {GROUPS[g]}
              </Link>
            ))}
          </div>
        </div>
      </div>

      {items.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">
            Nenhuma tarefa com datas neste período. Defina início e prazo nas
            tarefas para vê-las aqui.
          </p>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <div className="flex min-w-max">
            {/* Coluna fixa com os nomes */}
            <div className="sticky left-0 z-20 w-56 shrink-0 border-r border-ink-100 bg-white sm:w-72">
              <div className="flex h-12 items-end border-b border-ink-100 px-4 pb-2 text-xs font-medium uppercase tracking-wide text-ink-400">
                Tarefa
              </div>
              {orderedGroups.map(([name, list]) => (
                <div key={name}>
                  <div className="flex h-8 items-center bg-paper px-4 text-xs font-semibold text-ink-700">
                    {name} <span className="ml-1 font-normal text-ink-400">({list.length})</span>
                  </div>
                  {list.map((t) => (
                    <Link
                      key={t.id}
                      href={`/tarefas/${t.id}`}
                      className="flex h-10 flex-col justify-center border-b border-ink-50 px-4 hover:bg-brand-50"
                    >
                      <span className="truncate text-sm text-ink-800">{t.title}</span>
                      <span className="truncate text-xs text-ink-400">
                        {group === "responsavel"
                          ? (t.clientName ?? "Interno")
                          : (t.assigneeName ?? "Sem responsável")}
                      </span>
                    </Link>
                  ))}
                </div>
              ))}
            </div>

            {/* Linha do tempo */}
            <div className="relative" style={{ width: gridWidth }}>
              {/* Cabeçalho: semanas + dias */}
              <div className="grid h-12 border-b border-ink-100" style={gridCols}>
                {days.map((d, i) => {
                  const date = new Date(`${d}T12:00:00Z`);
                  const dow = date.getUTCDay();
                  const isMonday = dow === 1;
                  return (
                    <div
                      key={d}
                      className={`relative flex flex-col items-center justify-end pb-1 text-[11px] ${
                        dow === 0 || dow === 6 ? "text-ink-300" : "text-ink-500"
                      } ${i === todayIdx ? "font-bold text-brand-600" : ""}`}
                    >
                      {isMonday && (
                        <span className="absolute left-1 top-1 whitespace-nowrap text-[11px] font-medium text-ink-500">
                          {fmtDay.format(date)}
                        </span>
                      )}
                      {date.getUTCDate()}
                    </div>
                  );
                })}
              </div>

              {/* Fundo: fins de semana, divisões de semana e hoje */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 top-12 grid" style={gridCols}>
                {days.map((d, i) => {
                  const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
                  return (
                    <div
                      key={d}
                      className={`${dow === 0 || dow === 6 ? "bg-ink-50" : ""} ${
                        dow === 1 ? "border-l border-ink-100" : ""
                      } ${i === todayIdx ? "border-l-2 border-accent-500" : ""}`}
                    />
                  );
                })}
              </div>

              {/* Barras */}
              {orderedGroups.map(([name, list]) => (
                <div key={name} className="relative">
                  <div className="h-8" />
                  {list.map((t) => (
                    <div key={t.id} className="relative grid h-10 items-center border-b border-ink-50" style={gridCols}>
                      <Link
                        href={`/tarefas/${t.id}`}
                        title={`${t.title}\n${STATUS_META[t.status].label}${t.overdue ? " · ATRASADA" : ""}\nInício: ${fmtDateTime.format(t.start)}${t.estimatedStart ? " (estimado)" : ""}\nPrazo: ${t.dueDate ? fmtDateTime.format(t.dueDate) : "—"}`}
                        className={`z-10 mx-0.5 flex h-6 items-center overflow-hidden px-2 text-[11px] font-medium shadow-sm transition hover:brightness-110 ${barClass(t.status, t.overdue)} ${
                          t.clippedLeft ? "rounded-l-none" : "rounded-l-md"
                        } ${t.clippedRight ? "rounded-r-none" : "rounded-r-md"} ${
                          t.estimatedStart ? "border border-dashed border-white/70" : ""
                        }`}
                        style={{ gridColumn: `${t.col + 1} / span ${t.span}` }}
                      >
                        <span className="truncate">{t.span * dayWidth > 70 ? t.title : ""}</span>
                      </Link>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}

      <div className="flex flex-wrap gap-4 text-xs text-ink-500">
        {[
          ["bg-ink-300", "A fazer"],
          ["bg-brand-500", "Em execução"],
          ["bg-warning", "Em aprovação / aprovada"],
          ["bg-white ring-2 ring-inset ring-danger", "Reprovada / bloqueada"],
          ["bg-danger", "Atrasada"],
          ["bg-success/80", "Concluída"],
        ].map(([cls, label]) => (
          <span key={label} className="flex items-center gap-1.5">
            <span className={`inline-block h-3 w-5 rounded ${cls}`} />
            {label}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-0.5 bg-accent-500" /> Hoje
        </span>
      </div>
    </div>
  );
}
