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

export function RunLog({ runs }: { runs: RunDTO[] }) {
  if (runs.length === 0) {
    return <Card className="p-8 text-center text-sm text-ink-500">Nenhuma execução ainda.</Card>;
  }
  return (
    <Card className="divide-y divide-ink-100">
      {runs.map((r) => (
        <details key={r.id} className="group px-4 py-3">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 text-sm">
            <Badge color={STATUS[r.status].color}>{STATUS[r.status].label}</Badge>
            <span className="text-ink-500">{fmt.format(new Date(r.startedAt))}</span>
            <span className="text-ink-700">
              {ORIGIN[r.origin] ?? r.origin}
              {r.scheduleName && `: ${r.scheduleName}`}
            </span>
            <span className="min-w-0 flex-1 truncate text-ink-600">{r.input}</span>
            <span className="text-xs text-ink-400">
              {r.durationMs !== null && `${(r.durationMs / 1000).toFixed(1)}s`}
              {r.tokensIn !== null && ` · ${r.tokensIn}+${r.tokensOut ?? 0} tokens`}
            </span>
          </summary>
          <div className="mt-3 space-y-2 text-sm">
            <p className="text-xs text-ink-500">
              {r.provider} · <span className="font-mono">{r.model}</span>
            </p>
            <Section title="Entrada" text={r.input} />
            {r.output && <Section title="Saída" text={r.output} />}
            {r.error && <Section title="Erro" text={r.error} danger />}
          </div>
        </details>
      ))}
    </Card>
  );
}

function Section({ title, text, danger }: { title: string; text: string | null; danger?: boolean }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase text-ink-400">{title}</p>
      <p className={`whitespace-pre-wrap ${danger ? "text-danger" : "text-ink-800"}`}>{text}</p>
    </div>
  );
}
