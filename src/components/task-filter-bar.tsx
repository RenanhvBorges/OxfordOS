"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { STATUS_META, AREA_META } from "@/lib/tasks";
import {
  SITUACOES,
  SITUACAO_LABEL,
  PRAZOS,
  PRAZO_LABEL,
  NONE,
} from "@/lib/task-filters";
import { TASK_STATUS, TASK_AREA } from "@/db/schema";

interface Option {
  id: string;
  name: string;
}

const selectCls =
  "h-9 rounded-lg border border-ink-200 bg-white px-2.5 text-sm text-ink-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

/**
 * Barra de filtros das listas de tarefas. O estado vive na URL, então a
 * página (Server Component) refaz a consulta já filtrada no banco.
 */
export function TaskFilterBar({
  users,
  clients,
  showArea = true,
  resultCount,
  hideCount = false,
}: {
  /** Omitir esconde o filtro de responsável (ex: Minhas Tarefas). */
  users?: Option[];
  /** Omitir esconde o filtro de cliente (ex: página do cliente). */
  clients?: Option[];
  showArea?: boolean;
  resultCount: number;
  /** Esconde o contador (ex: cronograma, que tem o próprio). */
  hideCount?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");

  function update(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    // Status específico e "situação" competem: escolher um limpa o outro.
    if (key === "status" && value) next.delete("situacao");
    if (key === "situacao") next.delete("status");
    const qs = next.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }

  // Busca por texto com pequeno atraso para não recarregar a cada tecla.
  useEffect(() => {
    if ((params.get("q") ?? "") === q) return;
    const t = setTimeout(() => update("q", q.trim()), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const active = ["situacao", "status", "responsavel", "cliente", "area", "prazo", "q"].some(
    (k) => params.get(k),
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por título ou descrição…"
          className={`${selectCls} w-full sm:w-64`}
          aria-label="Buscar tarefas"
        />
        <select
          aria-label="Situação"
          className={selectCls}
          value={params.get("status") ? "" : (params.get("situacao") ?? "abertas")}
          onChange={(e) => update("situacao", e.target.value === "abertas" ? "" : e.target.value)}
        >
          {params.get("status") && <option value="">Situação: por status</option>}
          {SITUACOES.map((s) => (
            <option key={s} value={s}>
              {SITUACAO_LABEL[s]}
            </option>
          ))}
        </select>
        <select
          aria-label="Status"
          className={selectCls}
          value={params.get("status") ?? ""}
          onChange={(e) => update("status", e.target.value)}
        >
          <option value="">Qualquer status</option>
          {TASK_STATUS.map((s) => (
            <option key={s} value={s}>
              {STATUS_META[s].label}
            </option>
          ))}
        </select>
        {users && (
          <select
            aria-label="Responsável"
            className={selectCls}
            value={params.get("responsavel") ?? ""}
            onChange={(e) => update("responsavel", e.target.value)}
          >
            <option value="">Qualquer responsável</option>
            <option value={NONE}>— Sem responsável —</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        )}
        {clients && (
          <select
            aria-label="Cliente"
            className={selectCls}
            value={params.get("cliente") ?? ""}
            onChange={(e) => update("cliente", e.target.value)}
          >
            <option value="">Qualquer cliente</option>
            <option value={NONE}>— Projeto interno —</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        {showArea && (
          <select
            aria-label="Área"
            className={selectCls}
            value={params.get("area") ?? ""}
            onChange={(e) => update("area", e.target.value)}
          >
            <option value="">Qualquer área</option>
            {TASK_AREA.map((a) => (
              <option key={a} value={a}>
                {AREA_META[a].label}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Prazo"
          className={selectCls}
          value={params.get("prazo") ?? ""}
          onChange={(e) => update("prazo", e.target.value)}
        >
          <option value="">Qualquer prazo</option>
          {PRAZOS.map((p) => (
            <option key={p} value={p}>
              {PRAZO_LABEL[p]}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-3 text-xs text-ink-400">
        {(!hideCount || pending) && (
          <span>
            {pending ? "Filtrando…" : `${resultCount} tarefa${resultCount === 1 ? "" : "s"}`}
          </span>
        )}
        {active && (
          <button
            type="button"
            onClick={() => {
              setQ("");
              startTransition(() => router.replace(pathname, { scroll: false }));
            }}
            className="text-brand-600 hover:underline"
          >
            Limpar filtros
          </button>
        )}
      </div>
    </div>
  );
}
