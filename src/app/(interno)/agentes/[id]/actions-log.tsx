"use client";

import { useState, useTransition } from "react";
import { Badge, Button, Card } from "@/components/ui";
import { TZ } from "@/lib/dates";
import type { ActionLogDTO } from "@/lib/agents/actions/log-service";
import { undoActionAction } from "./actions";

const fmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ });

const STATUS: Record<string, { label: string; color: "green" | "red" | "amber" | "slate" }> = {
  pendente: { label: "Tentativa enviada", color: "slate" },
  executada: { label: "Executada", color: "green" },
  simulada: { label: "Simulada", color: "slate" },
  recusada: { label: "Recusada", color: "amber" },
  erro: { label: "Erro", color: "red" },
};
const ACTION: Record<string, string> = { pausar: "Pausar", ativar: "Ativar", orcamento: "Orçamento diário" };
const ORIGIN: Record<string, string> = { chat: "Chat", agendada: "Agendada", desfazer: "Desfazer" };

function val(v: unknown): string {
  if (!v || typeof v !== "object") return "—";
  const o = v as { status?: string; dailyBudget?: number | null; currency?: string };
  const parts: string[] = [];
  if (o.status) parts.push(o.status);
  if (typeof o.dailyBudget === "number") parts.push(`${o.dailyBudget.toFixed(2)} ${o.currency ?? ""}`.trim());
  return parts.join(" · ") || "—";
}

export function ActionsLog({ agentId, rows, enabled }: { agentId: string; rows: ActionLogDTO[]; enabled: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function undo(r: ActionLogDTO) {
    if (!confirm(`Desfazer: ${ACTION[r.action] ?? r.action} em "${r.objectName ?? r.objectId}"? O valor volta para ${val(r.before)}.`)) return;
    setMsg(null);
    start(async () => {
      const res = await undoActionAction(agentId, r.id);
      setMsg({ ok: res.ok, text: res.ok ? (res.message ?? "Feito.") : (res.error ?? "Falha.") });
    });
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-500">
        Registro imutável de tudo o que o agente tentou nas plataformas (executado, simulado ou recusado), com valor
        anterior e novo.{" "}
        {!enabled && "As ações estão desligadas no servidor (AGENTS_ACTIONS_ENABLED); o desfazer também."}
      </p>
      {msg && <p className={`text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}
      {rows.length === 0 ? (
        <Card className="p-5 text-sm text-ink-500">Nenhuma ação registrada.</Card>
      ) : (
        <div className="space-y-2">
          {rows.map((r) => {
            const st = STATUS[r.status] ?? { label: r.status, color: "slate" as const };
            return (
              <Card key={r.id} className="p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge color={st.color}>{st.label}</Badge>
                  <span className="font-medium text-ink-800">{ACTION[r.action] ?? r.action}</span>
                  <span className="text-ink-600">
                    {r.objectType} “{r.objectName ?? r.objectId}” · {r.clientName ?? "—"} · {r.platform}
                  </span>
                  <span className="ml-auto text-xs text-ink-500">
                    {fmt.format(new Date(r.createdAt))} · {ORIGIN[r.origin] ?? r.origin}
                    {r.triggeredByName ? ` · ${r.triggeredByName}` : ""}
                  </span>
                </div>
                <p className="mt-1 text-ink-700">
                  {val(r.before)} → {val(r.after)}
                </p>
                {r.reason && <p className="mt-1 text-xs text-ink-500">Motivo: {r.reason}</p>}
                {r.error && <p className="mt-1 text-xs text-danger">{r.error}</p>}
                {r.undoable && enabled && (
                  <Button size="sm" variant="secondary" className="mt-2" disabled={pending} onClick={() => undo(r)}>
                    Desfazer
                  </Button>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
