"use client";

import { useState } from "react";
import { Markdown } from "@/components/markdown";
import { Badge, Card } from "@/components/ui";
import { TZ } from "@/lib/dates";
import type { RunDTO } from "@/lib/agents/run-service";

const fmt = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: TZ,
});

const STATUS: Record<RunDTO["status"], { label: string; color: "green" | "red" | "amber" | "slate" }> = {
  concluida: { label: "Concluída", color: "green" },
  erro: { label: "Erro", color: "red" },
  executando: { label: "Executando", color: "amber" },
  interrompida: { label: "Interrompida", color: "slate" },
};

const ORIGIN: Record<string, string> = { teste: "Teste", tarefa: "Tarefa", chat: "Chat", agendada: "Agendada" };

type Filter = "todas" | "concluida" | "erro";

/** Ícone por origem (traço simples, herda a cor do texto). */
function OriginIcon({ origin }: { origin: string }) {
  const common = { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (origin === "agendada")
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="6" />
        <path d="M8 4.5V8l2.5 1.5" />
      </svg>
    );
  if (origin === "chat")
    return (
      <svg {...common}>
        <path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" />
      </svg>
    );
  if (origin === "tarefa")
    return (
      <svg {...common}>
        <path d="M3 8.5l3 3 7-7" />
      </svg>
    );
  return (
    <svg {...common}>
      <path d="M6 2.5h4M7 2.5v4L3.5 12.5a1 1 0 0 0 .9 1.5h7.2a1 1 0 0 0 .9-1.5L9 6.5v-4" />
    </svg>
  );
}

export function RunLog({ runs }: { runs: RunDTO[] }) {
  const [filter, setFilter] = useState<Filter>("todas");
  if (runs.length === 0) {
    return <Card className="p-8 text-center text-sm text-ink-500">Nenhuma execução ainda.</Card>;
  }
  const shown = runs.filter((r) => filter === "todas" || r.status === filter);
  const errors = runs.filter((r) => r.status === "erro").length;
  const FILTERS: { key: Filter; label: string }[] = [
    { key: "todas", label: `Todas (${runs.length})` },
    { key: "concluida", label: `Concluídas (${runs.filter((r) => r.status === "concluida").length})` },
    { key: "erro", label: `Erros (${errors})` },
  ];

  return (
    <div className="space-y-3">
      <div className="flex gap-1">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={`rounded-lg px-3 py-1 text-sm font-medium transition-colors ${
              filter === f.key ? "bg-ink-800 text-white" : "text-ink-600 hover:bg-ink-100"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <Card className="p-8 text-center text-sm text-ink-500">Nenhuma execução neste filtro.</Card>
      ) : (
        <Card className="divide-y divide-ink-100">
          {shown.map((r) => (
            <details key={r.id} className="group px-4 py-3">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 text-sm">
                <Badge color={STATUS[r.status].color}>{STATUS[r.status].label}</Badge>
                <span className="text-ink-500">{fmt.format(new Date(r.startedAt))}</span>
                <span className="inline-flex items-center gap-1.5 text-ink-700">
                  <OriginIcon origin={r.origin} />
                  {ORIGIN[r.origin] ?? r.origin}
                  {r.scheduleName && `: ${r.scheduleName}`}
                  {r.origin === "chat" && r.triggeredByName && ` · ${r.triggeredByName}`}
                </span>
                <span className="min-w-0 flex-1 truncate text-ink-600">{r.input}</span>
                <span className="text-xs text-ink-400">
                  {r.durationMs !== null && `${(r.durationMs / 1000).toFixed(1)}s`}
                  {r.tokensIn !== null && ` · ${r.tokensIn}+${r.tokensOut ?? 0} tokens`}
                </span>
              </summary>
              <div className="mt-3 space-y-3 text-sm">
                <p className="text-xs text-ink-500">
                  {r.provider} · <span className="font-mono">{r.model}</span>
                </p>
                <div>
                  <p className="text-xs font-medium uppercase text-ink-400">Entrada</p>
                  <p className="whitespace-pre-wrap text-ink-800">{r.input}</p>
                </div>
                {r.steps.length > 0 && (
                  <div>
                    <p className="text-xs font-medium uppercase text-ink-400">Ferramentas ({r.steps.length})</p>
                    <ol className="mt-1 space-y-1">
                      {r.steps.map((st) => (
                        <li key={st.idx} className="rounded bg-ink-50 px-2 py-1 text-xs text-ink-700">
                          <span className={`font-mono font-medium ${st.ok ? "" : "text-danger"}`}>
                            {st.idx + 1}. {st.tool}
                            {!st.ok && " (erro)"}
                          </span>
                          {st.durationMs !== null && <span className="text-ink-400"> · {st.durationMs} ms</span>}
                          {st.input && <p className="whitespace-pre-wrap break-all text-ink-500">→ {st.input}</p>}
                          {st.output && <p className="whitespace-pre-wrap break-all">← {st.output}</p>}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
                {r.output && (
                  <div>
                    <p className="text-xs font-medium uppercase text-ink-400">Saída</p>
                    <Markdown className="text-ink-800">{r.output}</Markdown>
                  </div>
                )}
                {r.error && (
                  <div>
                    <p className="text-xs font-medium uppercase text-ink-400">Erro</p>
                    <p className="whitespace-pre-wrap text-danger">{r.error}</p>
                  </div>
                )}
              </div>
            </details>
          ))}
        </Card>
      )}
    </div>
  );
}
