"use client";

import { useState, useTransition } from "react";
import { Button, Input, Label, Card, Badge } from "@/components/ui";
import { fmtCurrency, fmtDecimal, fmtNumber, fmtPercent } from "@/lib/format";
import {
  computeBaseline,
  computeMonth,
  delta,
  MONTH_LABEL,
  type ManualBaseline,
  type ManualMonth,
} from "@/lib/manual-results";
import {
  saveBaselineAction,
  saveMonthAction,
  deleteMonthAction,
} from "./manual-results-actions";

/**
 * Resultados lançados à mão (sem API). Antes x depois da Oxford e evolução
 * mês a mês. Visível só para o admin do sistema.
 */
export function ManualResultsPanel({
  clientId,
  baseline,
  months,
  today,
}: {
  clientId: string;
  baseline: ManualBaseline | null;
  months: ManualMonth[];
  today: string;
}) {
  const [pending, startTransition] = useTransition();
  const [editingBaseline, setEditingBaseline] = useState(!baseline);
  const [monthForm, setMonthForm] = useState<ManualMonth | "new" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const contract = baseline?.contractStartDate ?? null;
  const rows = months.map((m) => computeMonth(m, contract, today));
  const base = computeBaseline(baseline);
  // Referência do "depois": último mês completo; se não houver, o mais recente.
  const latest = [...rows].reverse().find((r) => !r.partial) ?? rows[rows.length - 1];

  function submit(
    e: React.FormEvent<HTMLFormElement>,
    action: (id: string, fd: FormData) => Promise<{ ok: boolean; error?: string; message?: string }>,
    onOk: () => void,
  ) {
    e.preventDefault();
    setMsg(null);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await action(clientId, fd);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) onOk();
    });
  }

  function remove(id: string) {
    if (!confirm("Remover este mês?")) return;
    startTransition(async () => {
      const res = await deleteMonthAction(clientId, id);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
    });
  }

  const editing = monthForm && monthForm !== "new" ? monthForm : null;

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold">Resultados (lançamento manual)</h2>
          <Badge color="accent">Somente admin</Badge>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setEditingBaseline((v) => !v)}>
            {editingBaseline ? "Fechar" : "Antes da Oxford"}
          </Button>
          <Button size="sm" onClick={() => setMonthForm(monthForm ? null : "new")}>
            {monthForm ? "Cancelar" : "Lançar mês"}
          </Button>
        </div>
      </div>
      <p className="mt-1 text-xs text-ink-500">
        Para clientes sem acesso às APIs de anúncios. Lance os totais de cada mês;
        médias diárias, ticket e ROAS são calculados (meses parciais usam só os dias
        corridos desde o contrato / até hoje).
      </p>

      {editingBaseline && (
        <form
          onSubmit={(e) => submit(e, saveBaselineAction, () => setEditingBaseline(false))}
          className="mt-4 grid gap-3 rounded-lg border border-ink-200 p-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div>
            <Label>Início do contrato</Label>
            <Input type="date" name="contractStartDate" defaultValue={contract ?? ""} />
          </div>
          <div>
            <Label>Investimento/dia antes (R$)</Label>
            <Input name="dailySpend" inputMode="decimal" defaultValue={baseline?.dailySpend ?? ""} />
          </div>
          <div>
            <Label>Vendas/dia antes</Label>
            <Input name="dailyOrders" inputMode="decimal" defaultValue={baseline?.dailyOrders ?? ""} />
          </div>
          <div>
            <Label>Ticket médio antes (R$)</Label>
            <Input name="avgTicket" inputMode="decimal" defaultValue={baseline?.avgTicket ?? ""} />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <Label>Observações</Label>
            <Input name="notes" defaultValue={baseline?.notes ?? ""} />
          </div>
          <div className="flex items-end">
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Salvando…" : "Salvar linha de base"}
            </Button>
          </div>
        </form>
      )}

      {monthForm && (
        <form
          key={editing?.id ?? "new"}
          onSubmit={(e) => submit(e, saveMonthAction, () => setMonthForm(null))}
          className="mt-4 grid gap-3 rounded-lg border border-ink-200 p-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div>
            <Label>Mês</Label>
            <Input
              type="month"
              name="month"
              required
              defaultValue={editing ? editing.month.slice(0, 7) : today.slice(0, 7)}
              readOnly={Boolean(editing)}
            />
          </div>
          <div>
            <Label>Investimento em anúncios (R$)</Label>
            <Input name="adSpend" inputMode="decimal" required defaultValue={editing?.adSpend ?? ""} />
          </div>
          <div>
            <Label>Vendas (pedidos)</Label>
            <Input name="orders" inputMode="numeric" required defaultValue={editing?.orders ?? ""} />
          </div>
          <div>
            <Label>Faturamento (R$)</Label>
            <Input name="revenue" inputMode="decimal" required defaultValue={editing?.revenue ?? ""} />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <Label>Observações</Label>
            <Input name="notes" defaultValue={editing?.notes ?? ""} />
          </div>
          <div className="flex items-end">
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Salvando…" : "Salvar mês"}
            </Button>
          </div>
        </form>
      )}

      {msg?.text && (
        <p className={`mt-3 text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>
          {msg.text}
        </p>
      )}

      {(base || latest) && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Compare
            label="Vendas/dia"
            before={base?.ordersPerDay}
            after={latest?.ordersPerDay}
            fmt={(n) => fmtDecimal(n, 1)}
          />
          <Compare label="Ticket médio" before={base?.avgTicket} after={latest?.avgTicket} fmt={fmtCurrency} />
          <Compare
            label="Faturamento/dia"
            before={base?.revenuePerDay}
            after={latest?.revenuePerDay}
            fmt={fmtCurrency}
          />
          <Compare
            label="ROAS"
            before={base && base.spendPerDay > 0 ? base.roas : undefined}
            after={latest?.roas}
            fmt={(n) => `${fmtDecimal(n, 2)}x`}
          />
        </div>
      )}
      {latest && (
        <p className="mt-2 text-xs text-ink-400">
          “Agora” = {MONTH_LABEL(latest.month)}
          {latest.partial ? " (parcial)" : ""}.
          {contract && ` Contrato desde ${contract.split("-").reverse().join("/")}.`}
        </p>
      )}

      {rows.length > 0 ? (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-200 text-left text-xs text-ink-500">
                <th className="py-2 pr-3 font-medium">Mês</th>
                <th className="py-2 pr-3 text-right font-medium">Investimento</th>
                <th className="py-2 pr-3 text-right font-medium">Vendas</th>
                <th className="py-2 pr-3 text-right font-medium">Vendas/dia</th>
                <th className="py-2 pr-3 text-right font-medium">Ticket</th>
                <th className="py-2 pr-3 text-right font-medium">Faturamento</th>
                <th className="py-2 pr-3 text-right font-medium">ROAS</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {[...rows].reverse().map((r) => (
                <tr key={r.id} className="border-b border-ink-100 last:border-0">
                  <td className="py-2 pr-3 text-ink-800">
                    {MONTH_LABEL(r.month)}
                    {r.partial && <span className="ml-1 text-xs text-ink-400">({r.days}d)</span>}
                    {r.notes && <p className="text-xs text-ink-400">{r.notes}</p>}
                  </td>
                  <td className="py-2 pr-3 text-right">{fmtCurrency(r.adSpend)}</td>
                  <td className="py-2 pr-3 text-right">{fmtNumber(r.orders)}</td>
                  <td className="py-2 pr-3 text-right">{fmtDecimal(r.ordersPerDay, 1)}</td>
                  <td className="py-2 pr-3 text-right">{fmtCurrency(r.avgTicket)}</td>
                  <td className="py-2 pr-3 text-right font-medium">{fmtCurrency(r.revenue)}</td>
                  <td className="py-2 pr-3 text-right">{fmtDecimal(r.roas, 2)}x</td>
                  <td className="py-2 text-right whitespace-nowrap">
                    <button
                      className="text-xs text-brand-600 hover:underline"
                      onClick={() => setMonthForm(months.find((m) => m.id === r.id) ?? null)}
                    >
                      Editar
                    </button>
                    <button
                      className="ml-3 text-xs text-red-700 hover:underline"
                      onClick={() => remove(r.id)}
                      disabled={pending}
                    >
                      Remover
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-5 text-sm text-ink-500">Nenhum mês lançado ainda.</p>
      )}
    </Card>
  );
}

function Compare({
  label,
  before,
  after,
  fmt,
}: {
  label: string;
  before?: number;
  after?: number;
  fmt: (n: number) => string;
}) {
  const d = before != null && after != null ? delta(after, before) : null;
  return (
    <div className="rounded-lg border border-ink-200 p-3">
      <p className="text-xs text-ink-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-ink-950">{after != null ? fmt(after) : "—"}</p>
      <p className="text-xs text-ink-500">
        antes: {before != null ? fmt(before) : "—"}
        {d != null && (
          <span className={`ml-2 font-medium ${d >= 0 ? "text-green-700" : "text-red-700"}`}>
            {d >= 0 ? "+" : ""}
            {fmtPercent(d, 0)}
          </span>
        )}
      </p>
    </div>
  );
}
