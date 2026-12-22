import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, can } from "@/lib/session";
import { listScopedTasks } from "@/lib/task-service";
import { TaskCard, type TaskCardData } from "@/components/task-card";
import { Button, Card } from "@/components/ui";
import { STATUS_META } from "@/lib/tasks";
import { tasks as tasksTable, type TaskStatus } from "@/db/schema";
import { eq } from "drizzle-orm";
import { listActiveUsers } from "@/lib/queries";
import { listVisibleClients, taskScopeCondition } from "@/lib/scope";
import { parseTaskFilters, hasActiveFilters } from "@/lib/task-filters";
import { TaskFilterBar } from "@/components/task-filter-bar";
import { GanttView } from "./_components/gantt-view";

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const VISOES = { lista: "Lista", cronograma: "Cronograma" } as const;
type Visao = keyof typeof VISOES;

/**
 * Tela única de Tarefas (Princípio de design 3): a lista "Minhas Tarefas" e o
 * cronograma (Gantt) são duas visões do mesmo conjunto, com os mesmos filtros.
 *  - escopo "minhas": só o que é do usuário;
 *  - escopo "todas": tudo que o cargo enxerga (PM/Gestor de Tráfego: só os
 *    clientes em que estão elencados; Head/CEO/COO: todos os clientes).
 * A lista abre em "minhas"; o cronograma, em "todas".
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const params = await searchParams;
  const filters = parseTaskFilters(params);
  const visao: Visao = one(params.visao) === "cronograma" ? "cronograma" : "lista";
  const escopoParam = one(params.escopo);
  const escopo: "minhas" | "todas" =
    escopoParam === "minhas" || escopoParam === "todas"
      ? escopoParam
      : visao === "cronograma"
        ? "todas"
        : "minhas";

  const [scopeAll, clientOptions, users] = await Promise.all([
    taskScopeCondition(user),
    listVisibleClients(user).then((cs) => cs.map((c) => ({ id: c.id, name: c.name }))),
    escopo === "todas" ? listActiveUsers() : Promise.resolve([]),
  ]);
  const scope = escopo === "minhas" ? eq(tasksTable.assigneeId, user.id) : scopeAll;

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
    return qs ? `/?${qs}` : "/";
  };
  const segCls = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
      active ? "bg-brand-500 text-white" : "text-ink-600 hover:bg-ink-100"
    }`;

  // Lista: carrega só quando é a visão ativa.
  let listContent: React.ReactNode = null;
  let resultCount = 0;
  if (visao === "lista") {
    const rows = await listScopedTasks(scope, filters);
    const list = rows as unknown as TaskCardData[];
    resultCount = list.length;

    const groups = new Map<TaskStatus, TaskCardData[]>();
    for (const t of list) {
      const s = t.status as TaskStatus;
      if (!groups.has(s)) groups.set(s, []);
      groups.get(s)!.push(t);
    }
    const orderedStatuses = [...groups.keys()].sort(
      (a, b) => STATUS_META[a].order - STATUS_META[b].order,
    );

    listContent =
      list.length === 0 && hasActiveFilters(filters) ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">Nenhuma tarefa com esses filtros.</p>
        </Card>
      ) : list.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">
            {escopo === "minhas"
              ? "Nenhuma tarefa em aberto com você. Quando algo for seu, aparece aqui."
              : "Nenhuma tarefa em aberto no seu escopo."}
          </p>
          {can(user, "tarefas.criar") && (
            <Link href="/tarefas/nova" className="mt-4 inline-block">
              <Button variant="secondary">Criar a primeira tarefa</Button>
            </Link>
          )}
        </Card>
      ) : (
        <div className="space-y-6">
          {orderedStatuses.map((status) => (
            <section key={status}>
              <div className="mb-2 flex items-center gap-2">
                <h2 className="text-sm font-semibold text-ink-700">
                  {STATUS_META[status].label}
                </h2>
                <span className="text-xs text-ink-400">{groups.get(status)!.length}</span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {groups.get(status)!.map((t) => (
                  <TaskCard key={t.id} task={t} showAssignee={escopo === "todas"} />
                ))}
              </div>
            </section>
          ))}
        </div>
      );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between">
        <div>
          <p className="eyebrow text-xs text-ink-400">Painel de operação</p>
          <h1 className="mt-1 font-display text-4xl text-ink-950">Tarefas</h1>
          <p className="mt-1 text-sm text-ink-500">
            Olá, {user.name.split(" ")[0]}. Lista e cronograma do mesmo conjunto de tarefas.
          </p>
        </div>
        {can(user, "tarefas.criar") && (
          <Link href="/tarefas/nova">
            <Button>Nova tarefa</Button>
          </Link>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-xl bg-white p-1 ring-1 ring-ink-100">
          {(Object.keys(VISOES) as Visao[]).map((v) => (
            <Link
              key={v}
              href={link({ visao: v === "lista" ? null : v })}
              className={segCls(v === visao)}
            >
              {VISOES[v]}
            </Link>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <span className="mr-1 text-xs text-ink-400">Mostrar</span>
          <Link href={link({ escopo: "minhas" })} className={segCls(escopo === "minhas")}>
            Minhas
          </Link>
          <Link href={link({ escopo: "todas" })} className={segCls(escopo === "todas")}>
            {scopeAll === undefined ? "Todas" : "Do meu escopo"}
          </Link>
        </div>
      </div>

      <TaskFilterBar
        users={escopo === "todas" ? users.map((u) => ({ id: u.id, name: u.name })) : undefined}
        clients={clientOptions}
        resultCount={resultCount}
        hideCount={visao === "cronograma"}
      />

      {visao === "lista" ? (
        listContent
      ) : (
        <GanttView scope={scope} filters={filters} params={params} />
      )}
    </div>
  );
}
