"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button, Input, Card, Badge } from "@/components/ui";
import { AREA_META } from "@/lib/tasks";
import type { TaskArea } from "@/db/schema";
import { resolveSosAction, createAuditAction } from "./actions";

interface OpenSos {
  id: string;
  taskId: string;
  taskTitle: string;
  clientName: string | null;
  area: string;
  theme: string;
  description: string | null;
  requesterName: string | null;
  createdAt: string;
}
interface AuditItem {
  id: string;
  title: string;
  area: string;
  status: string;
  clientName: string | null;
  assigneeName: string | null;
}
interface AuditRow {
  id: string;
  taskId: string;
  taskTitle: string;
  rating: string;
  notes: string | null;
  auditorName: string | null;
  createdAt: string;
}
interface Stat {
  count: number;
}

const RATING_META: Record<string, { label: string; color: "green" | "amber" | "red" }> = {
  bom: { label: "Bom", color: "green" },
  regular: { label: "Regular", color: "amber" },
  ruim: { label: "Ruim", color: "red" },
};

export function HeadClient({
  openSos,
  auditSample,
  recentAudits,
  themeStats,
  operatorStats,
}: {
  openSos: OpenSos[];
  auditSample: AuditItem[];
  recentAudits: AuditRow[];
  themeStats: (Stat & { theme: string })[];
  operatorStats: (Stat & { operator: string | null })[];
}) {
  const tabs = [
    { key: "sos", label: `SOS (${openSos.length})` },
    { key: "auditoria", label: "Auditoria" },
    { key: "treinamento", label: "Treinamento" },
  ] as const;
  const [tab, setTab] = useState<(typeof tabs)[number]["key"]>("sos");

  return (
    <div className="space-y-5">
      <div className="flex gap-1 border-b border-ink-200">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
              tab === t.key
                ? "border-brand-500 text-brand-700"
                : "border-transparent text-ink-500 hover:text-ink-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "sos" && <SosQueue items={openSos} />}
      {tab === "auditoria" && (
        <AuditPanel sample={auditSample} recent={recentAudits} />
      )}
      {tab === "treinamento" && (
        <TrainingPanel themeStats={themeStats} operatorStats={operatorStats} />
      )}
    </div>
  );
}

function SosQueue({ items }: { items: OpenSos[] }) {
  if (items.length === 0) {
    return (
      <Card className="p-10 text-center">
        <p className="text-sm text-ink-500">Nenhum SOS aberto no momento.</p>
      </Card>
    );
  }
  return (
    <div className="space-y-3">
      {items.map((s) => (
        <SosItem key={s.id} sos={s} />
      ))}
    </div>
  );
}

function SosItem({ sos }: { sos: OpenSos }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [resolution, setResolution] = useState("");
  const [error, setError] = useState<string | null>(null);

  function resolve(e: React.FormEvent) {
    e.preventDefault();
    if (!resolution.trim()) return;
    setError(null);
    startTransition(async () => {
      const res = await resolveSosAction(sos.id, resolution);
      if (!res.ok) setError(res.error ?? "Falha.");
      else router.refresh();
    });
  }

  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-medium text-ink-900">{sos.theme}</span>
            <Badge color="brand">
              {AREA_META[sos.area as TaskArea]?.label ?? sos.area}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-ink-600">{sos.description}</p>
          <p className="mt-1 text-xs text-ink-400">
            {sos.requesterName ?? "Operador"} · tarefa{" "}
            <Link
              href={`/tarefas/${sos.taskId}`}
              className="text-brand-600 hover:underline"
            >
              {sos.taskTitle}
            </Link>
            {sos.clientName ? ` · ${sos.clientName}` : ""}
          </p>
        </div>
      </div>
      <form onSubmit={resolve} className="mt-3 flex gap-2">
        <Input
          value={resolution}
          onChange={(e) => setResolution(e.target.value)}
          placeholder="Como foi resolvido / orientação dada"
        />
        <Button type="submit" size="sm" disabled={pending || !resolution.trim()}>
          Resolver
        </Button>
      </form>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </Card>
  );
}

function AuditPanel({
  sample,
  recent,
}: {
  sample: AuditItem[];
  recent: AuditRow[];
}) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="mb-3 text-sm font-semibold text-ink-700">
          Amostra para auditar ({sample.length})
        </h2>
        <p className="mb-3 text-xs text-ink-400">
          Entregas concluídas ainda não auditadas. Você escolhe o que revisar —
          não precisa auditar tudo.
        </p>
        {sample.length === 0 ? (
          <Card className="p-8 text-center">
            <p className="text-sm text-ink-500">Nada pendente de auditoria.</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {sample.map((t) => (
              <AuditItemRow key={t.id} item={t} />
            ))}
          </div>
        )}
      </div>

      {recent.length > 0 && (
        <div>
          <h2 className="mb-3 text-sm font-semibold text-ink-700">
            Auditorias recentes
          </h2>
          <Card className="divide-y divide-ink-100 p-0">
            {recent.map((a) => (
              <div key={a.id} className="flex items-center justify-between p-4">
                <div className="min-w-0">
                  <Link
                    href={`/tarefas/${a.taskId}`}
                    className="truncate text-sm font-medium text-ink-800 hover:text-brand-600"
                  >
                    {a.taskTitle}
                  </Link>
                  {a.notes && (
                    <p className="truncate text-xs text-ink-500">{a.notes}</p>
                  )}
                  <p className="text-xs text-ink-400">
                    {a.auditorName ?? "Head"}
                  </p>
                </div>
                <Badge color={RATING_META[a.rating]?.color ?? "slate"}>
                  {RATING_META[a.rating]?.label ?? a.rating}
                </Badge>
              </div>
            ))}
          </Card>
        </div>
      )}
    </div>
  );
}

function AuditItemRow({ item }: { item: AuditItem }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [, setRating] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(r: string) {
    setRating(r);
    setError(null);
    startTransition(async () => {
      const res = await createAuditAction(item.id, r as never, notes);
      if (!res.ok) {
        setError(res.error ?? "Falha.");
        setRating("");
      } else {
        router.refresh();
      }
    });
  }

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={`/tarefas/${item.id}`}
            className="text-sm font-medium text-ink-900 hover:text-brand-600"
          >
            {item.title}
          </Link>
          <p className="text-xs text-ink-400">
            {AREA_META[item.area as TaskArea]?.label ?? item.area}
            {item.clientName ? ` · ${item.clientName}` : ""}
            {item.assigneeName ? ` · ${item.assigneeName}` : ""}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Observações (opcional)"
          className="flex-1"
        />
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => submit("bom")}>
          Bom
        </Button>
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => submit("regular")}>
          Regular
        </Button>
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => submit("ruim")}>
          Ruim
        </Button>
      </div>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </Card>
  );
}

function TrainingPanel({
  themeStats,
  operatorStats,
}: {
  themeStats: (Stat & { theme: string })[];
  operatorStats: (Stat & { operator: string | null })[];
}) {
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      <Card className="p-6">
        <h2 className="mb-1 text-sm font-semibold text-ink-700">
          SOS por tema
        </h2>
        <p className="mb-3 text-xs text-ink-400">
          Onde a equipe mais trava — pauta de capacitação.
        </p>
        <RankList
          rows={themeStats.map((t) => ({ label: t.theme, count: t.count }))}
        />
      </Card>
      <Card className="p-6">
        <h2 className="mb-1 text-sm font-semibold text-ink-700">
          SOS por operador
        </h2>
        <p className="mb-3 text-xs text-ink-400">
          Quem mais aciona ajuda — foco de mentoria.
        </p>
        <RankList
          rows={operatorStats.map((o) => ({
            label: o.operator ?? "—",
            count: o.count,
          }))}
        />
      </Card>
    </div>
  );
}

function RankList({ rows }: { rows: { label: string; count: number }[] }) {
  if (rows.length === 0) {
    return <p className="text-sm text-ink-400">Sem dados ainda.</p>;
  }
  const max = Math.max(...rows.map((r) => r.count), 1);
  return (
    <ul className="space-y-2">
      {rows.map((r, i) => (
        <li key={i} className="flex items-center gap-3">
          <span className="w-32 shrink-0 truncate text-sm text-ink-700">
            {r.label}
          </span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-ink-100">
            <div
              className="h-full rounded-full bg-brand-500"
              style={{ width: `${(r.count / max) * 100}%` }}
            />
          </div>
          <span className="w-6 text-right text-sm tabular-nums text-ink-600">
            {r.count}
          </span>
        </li>
      ))}
    </ul>
  );
}
