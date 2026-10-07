"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { Button, Card, Input, Label } from "@/components/ui";
import {
  KPI_LIST,
  KPI_FORMATS,
  DEFAULT_KPIS,
  DEFAULT_CHARTS,
  MAX_KPIS,
  MAX_CHARTS,
  CHART_TYPES,
  CHART_TYPE_LABEL,
  EVENT_MEASURE_LABEL,
  buildKpiCatalog,
  isAdditiveKpi,
  isFormulaVariable,
  kpiOptionGroups,
  type ChartSpec,
  type ChartType,
  type ChartScope,
  type CustomMetricDef,
  type DonutDimension,
  type KpiCatalog,
  type KpiFormat,
  type KpiKey,
} from "@/lib/ads/kpis";
import { formulaVariables, parseFormula } from "@/lib/ads/formula";
import type { EventOption } from "@/lib/ads/events";
import { saveDashboardConfigAction } from "../actions";
import { deleteCustomMetricAction, saveCustomMetricAction } from "../custom-metric-actions";

const PLATFORM_TAG: Record<EventOption["platform"], string> = {
  std: "Todas",
  meta_ads: "Meta",
  google_ads: "Google",
};

const chip =
  "rounded-full border border-ink-200 bg-white px-2.5 py-1 text-xs text-ink-700 transition-colors hover:border-brand-500 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40";

/** Lista ordenável de KPIs escolhidos + o que dá para adicionar. */
function KpiPicker({
  selected,
  onChange,
  catalog,
  events,
  onManageCustom,
}: {
  selected: KpiKey[];
  onChange: (next: KpiKey[]) => void;
  catalog: KpiCatalog;
  events: EventOption[];
  onManageCustom: () => void;
}) {
  const [tab, setTab] = useState<"base" | "eventos" | "personalizadas">("base");
  const [q, setQ] = useState("");
  const full = selected.length >= MAX_KPIS;
  const add = (key: string) => !selected.includes(key) && !full && onChange([...selected, key]);
  const move = (i: number, d: -1 | 1) => {
    const next = [...selected];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const iconBtn =
    "flex h-7 w-7 items-center justify-center rounded-md text-ink-500 hover:bg-ink-100 hover:text-ink-900 disabled:opacity-30 disabled:hover:bg-transparent";
  const labelOf = (key: string) => catalog.get(key)?.label ?? "(métrica removida)";

  const term = q.trim().toLowerCase();
  const shownEvents = events.filter((e) => !term || e.label.toLowerCase().includes(term));
  const tabBtn = (on: boolean) =>
    `rounded-md px-2.5 py-1 text-xs font-medium ${on ? "bg-brand-500 text-white" : "text-ink-600 hover:bg-ink-100"}`;

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink-800">KPIs exibidos</h3>
        <span className="text-xs text-ink-400">
          {selected.length}/{MAX_KPIS} · ordem de exibição
        </span>
      </div>

      {selected.length === 0 ? (
        <p className="rounded-lg border border-dashed border-ink-200 px-3 py-4 text-center text-xs text-ink-400">
          Nenhum selecionado.
        </p>
      ) : (
        <ol className="space-y-1">
          {selected.map((key, i) => (
            <li key={key} className="flex items-center gap-1 rounded-lg border border-ink-100 bg-white px-2 py-1">
              <span className="w-5 text-center text-xs text-ink-400 tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-ink-800">{labelOf(key)}</span>
              <button type="button" className={iconBtn} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Subir ${labelOf(key)}`}>
                ↑
              </button>
              <button type="button" className={iconBtn} onClick={() => move(i, 1)} disabled={i === selected.length - 1} aria-label={`Descer ${labelOf(key)}`}>
                ↓
              </button>
              <button type="button" className={iconBtn} onClick={() => onChange(selected.filter((k) => k !== key))} aria-label={`Remover ${labelOf(key)}`}>
                ✕
              </button>
            </li>
          ))}
        </ol>
      )}

      <div className="mt-4 rounded-lg border border-ink-100 bg-ink-50/50 p-3">
        <div className="mb-2 flex flex-wrap gap-1">
          <button type="button" className={tabBtn(tab === "base")} onClick={() => setTab("base")}>
            Métricas
          </button>
          <button type="button" className={tabBtn(tab === "eventos")} onClick={() => setTab("eventos")}>
            Eventos de conversão
          </button>
          <button type="button" className={tabBtn(tab === "personalizadas")} onClick={() => setTab("personalizadas")}>
            Personalizadas
          </button>
        </div>

        {tab === "base" && (
          <div className="flex flex-wrap gap-1.5">
            {KPI_LIST.filter((k) => !selected.includes(k.key)).map((k) => (
              <button key={k.key} type="button" disabled={full} onClick={() => add(k.key)} className={chip}>
                + {k.short}
              </button>
            ))}
          </div>
        )}

        {tab === "eventos" && (
          <div className="space-y-2">
            <p className="text-xs text-ink-500">
              “Todas” soma Meta e Google (compras, carrinhos, checkouts…). Os demais são os
              eventos exatamente como cada plataforma reporta.
            </p>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar evento…" className="h-8" />
            <ul className="max-h-72 divide-y divide-ink-100 overflow-y-auto rounded-lg border border-ink-100 bg-white">
              {shownEvents.map((e) => (
                <li key={e.key} className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
                  <span className="min-w-0 text-sm text-ink-800">
                    {e.label}{" "}
                    <span className="text-xs text-ink-400">· {PLATFORM_TAG[e.platform]}</span>
                  </span>
                  <span className="flex gap-1">
                    {(["ev", "evv", "evc"] as const).map((m) => {
                      const key = `${m}:${e.key}`;
                      return (
                        <button
                          key={m}
                          type="button"
                          disabled={full || selected.includes(key)}
                          onClick={() => add(key)}
                          className={chip}
                          title={catalog.get(key)?.label}
                        >
                          + {EVENT_MEASURE_LABEL[m]}
                        </button>
                      );
                    })}
                  </span>
                </li>
              ))}
              {shownEvents.length === 0 && (
                <li className="px-3 py-4 text-center text-xs text-ink-400">Nenhum evento encontrado.</li>
              )}
            </ul>
          </div>
        )}

        {tab === "personalizadas" && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {catalog.custom.map((c) => {
                const key = `cm:${c.id}`;
                return (
                  <button key={c.id} type="button" disabled={full || selected.includes(key)} onClick={() => add(key)} className={chip}>
                    + {c.name}
                  </button>
                );
              })}
              {catalog.custom.length === 0 && (
                <p className="text-xs text-ink-500">Nenhuma métrica personalizada ainda.</p>
              )}
            </div>
            <button type="button" onClick={onManageCustom} className="text-xs font-medium text-brand-600 hover:underline">
              Criar ou editar métricas personalizadas →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const SCOPE_LABEL: Record<ChartScope, string> = {
  comparar: "Comparar plataformas",
  meta_ads: "Meta Ads",
  google_ads: "Google Ads",
};

const iconBtn =
  "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-500 hover:bg-ink-100 hover:text-ink-900 disabled:opacity-30 disabled:hover:bg-transparent";
const selCls =
  "h-8 min-w-0 max-w-full truncate rounded-lg border border-ink-200 bg-white px-2 text-xs text-ink-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

/** Lista de gráficos: cada um com KPI, tipo e visão (até MAX_CHARTS). */
function ChartEditor({
  charts,
  onChange,
  catalog,
  events,
}: {
  charts: ChartSpec[];
  onChange: (next: ChartSpec[]) => void;
  catalog: KpiCatalog;
  events: EventOption[];
}) {
  const update = (i: number, patch: Partial<ChartSpec>) =>
    onChange(
      charts.map((c, k) => {
        if (k !== i) return c;
        const next = { ...c, ...patch };
        // Rosca só com valores que se somam.
        if (next.type === "donut" && !isAdditiveKpi(next.kpi)) next.kpi = "spend";
        return next;
      }),
    );
  const move = (i: number, d: -1 | 1) => {
    const next = [...charts];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink-800">Gráficos</h3>
        <span className="text-xs text-ink-400">
          {charts.length}/{MAX_CHARTS} · cada um com KPI, tipo e visão
        </span>
      </div>

      {charts.length === 0 ? (
        <p className="rounded-lg border border-dashed border-ink-200 px-3 py-4 text-center text-xs text-ink-400">
          Nenhum gráfico.
        </p>
      ) : (
        <ol className="space-y-2">
          {charts.map((c, i) => {
            const donut = c.type === "donut";
            const groups = kpiOptionGroups(catalog, events, { additiveOnly: donut });
            const known = groups.some((g) => g.options.some((o) => o.key === c.kpi));
            return (
              <li key={i} className="rounded-lg border border-ink-100 bg-white p-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="w-5 text-center text-xs tabular-nums text-ink-400">{i + 1}</span>
                  <select aria-label={`KPI do gráfico ${i + 1}`} value={c.kpi} onChange={(e) => update(i, { kpi: e.target.value })} className={`${selCls} flex-1`}>
                    {!known && <option value={c.kpi}>{catalog.get(c.kpi)?.label ?? "(métrica removida)"}</option>}
                    {groups.map((g) => (
                      <optgroup key={g.label} label={g.label}>
                        {g.options.map((k) => (
                          <option key={k.key} value={k.key}>
                            {k.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <select aria-label={`Tipo do gráfico ${i + 1}`} value={c.type} onChange={(e) => update(i, { type: e.target.value as ChartType })} className={selCls}>
                    {CHART_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {CHART_TYPE_LABEL[t]}
                      </option>
                    ))}
                  </select>
                  <button type="button" className={iconBtn} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Subir gráfico ${i + 1}`}>↑</button>
                  <button type="button" className={iconBtn} onClick={() => move(i, 1)} disabled={i === charts.length - 1} aria-label={`Descer gráfico ${i + 1}`}>↓</button>
                  <button type="button" className={iconBtn} onClick={() => onChange(charts.filter((_, k) => k !== i))} aria-label={`Remover gráfico ${i + 1}`}>✕</button>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-6">
                  {donut && (
                    <select aria-label={`Dividir gráfico ${i + 1} por`} value={c.by} onChange={(e) => update(i, { by: e.target.value as DonutDimension })} className={selCls}>
                      <option value="campaign">Por campanha</option>
                      <option value="platform">Por plataforma</option>
                    </select>
                  )}
                  {!(donut && c.by === "platform") && (
                    <select aria-label={`Visão do gráfico ${i + 1}`} value={c.scope} onChange={(e) => update(i, { scope: e.target.value as ChartScope })} className={selCls}>
                      {(Object.keys(SCOPE_LABEL) as ChartScope[]).map((s) => (
                        <option key={s} value={s}>
                          {SCOPE_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <button
        type="button"
        disabled={charts.length >= MAX_CHARTS}
        onClick={() => onChange([...charts, { kpi: "spend", type: "line", scope: "comparar", by: "campaign" }])}
        className="mt-3 rounded-full border border-ink-200 bg-white px-3 py-1.5 text-xs font-medium text-ink-700 transition-colors hover:border-brand-500 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40"
      >
        + Adicionar gráfico
      </button>
    </div>
  );
}

/** Troca {chave} pelo nome legível, para conferir a fórmula. */
function readableFormula(formula: string, catalog: KpiCatalog): string {
  return formula.replace(/\{([^}]*)\}/g, (_, key: string) => {
    const def = isFormulaVariable(key.trim()) ? catalog.get(key.trim()) : null;
    return def ? `[${def.label}]` : `[? ${key}]`;
  });
}

function formulaError(formula: string): string | null {
  if (!formula.trim()) return null;
  try {
    const vars = [...formulaVariables(parseFormula(formula))];
    const bad = vars.find((v) => !isFormulaVariable(v));
    if (bad) return `Variável desconhecida: {${bad}}`;
    if (vars.length === 0) return "Use pelo menos uma métrica.";
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : "Fórmula inválida.";
  }
}

/** Criação/edição das métricas personalizadas (valem para todos os clientes). */
function CustomMetricsManager({
  metrics,
  onSaved,
  onDeleted,
  catalog,
  events,
}: {
  metrics: CustomMetricDef[];
  onSaved: (m: CustomMetricDef) => void;
  onDeleted: (id: string) => void;
  catalog: KpiCatalog;
  events: EventOption[];
}) {
  const [editing, setEditing] = useState<CustomMetricDef | "new" | null>(null);
  const [name, setName] = useState("");
  const [formula, setFormula] = useState("");
  const [format, setFormat] = useState<KpiFormat>("percent");
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);

  // Variáveis: métricas base e eventos (quantidade/valor/custo), sem outras personalizadas.
  const varGroups = useMemo(
    () => kpiOptionGroups(buildKpiCatalog({ eventLabels: catalog.eventLabels }), events),
    [catalog.eventLabels, events],
  );

  function open(m: CustomMetricDef | "new") {
    setEditing(m);
    setMsg(null);
    setName(m === "new" ? "" : m.name);
    setFormula(m === "new" ? "" : m.formula);
    setFormat(m === "new" ? "percent" : m.format);
  }

  function insert(key: string) {
    if (!key) return;
    const el = ref.current;
    const token = `{${key}}`;
    const start = el?.selectionStart ?? formula.length;
    const end = el?.selectionEnd ?? formula.length;
    const next = formula.slice(0, start) + token + formula.slice(end);
    setFormula(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function save() {
    if (!editing) return;
    const id = editing === "new" ? null : editing.id;
    startTransition(async () => {
      const res = await saveCustomMetricAction(id, { name, formula, format });
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok && res.id) {
        onSaved({ id: res.id, name: name.trim(), formula: formula.trim(), format });
        setEditing(null);
      }
    });
  }

  function remove(m: CustomMetricDef) {
    if (!confirm(`Excluir a métrica “${m.name}”? Ela some do dashboard de todos os clientes que a usam.`)) return;
    startTransition(async () => {
      const res = await deleteCustomMetricAction(m.id);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) onDeleted(m.id);
    });
  }

  const err = formulaError(formula);

  return (
    <div className="space-y-3 rounded-lg border border-ink-100 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-ink-800">Métricas personalizadas</h3>
          <p className="text-xs text-ink-500">
            Fórmulas sobre as métricas e os eventos — ex: Connect Rate = visitas à página de
            destino ÷ cliques. Valem para todos os clientes; cada cliente escolhe se exibe.
          </p>
        </div>
        {editing === null && (
          <Button size="sm" variant="secondary" onClick={() => open("new")}>
            Nova métrica
          </Button>
        )}
      </div>

      {editing === null && metrics.length > 0 && (
        <ul className="divide-y divide-ink-100 rounded-lg border border-ink-100 bg-white">
          {metrics.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink-800">{m.name}</p>
                <p className="truncate text-xs text-ink-500">{readableFormula(m.formula, catalog)}</p>
              </div>
              <span className="flex gap-1">
                <Button size="sm" variant="secondary" onClick={() => open(m)}>
                  Editar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => remove(m)} disabled={pending}>
                  Excluir
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {editing !== null && (
        <div className="space-y-3 rounded-lg bg-ink-50 p-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
            <div>
              <Label htmlFor="cm-name">Nome</Label>
              <Input id="cm-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Ex: Connect Rate" />
            </div>
            <div>
              <Label htmlFor="cm-format">Formato</Label>
              <select id="cm-format" value={format} onChange={(e) => setFormat(e.target.value as KpiFormat)} className={`${selCls} h-10 w-full text-sm`}>
                {KPI_FORMATS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <Label htmlFor="cm-formula">Fórmula</Label>
            <select
              aria-label="Inserir métrica na fórmula"
              value=""
              onChange={(e) => insert(e.target.value)}
              className={`${selCls} mb-1.5 w-full`}
            >
              <option value="">+ Inserir métrica ou evento…</option>
              {varGroups.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.options.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <textarea
              id="cm-formula"
              ref={ref}
              value={formula}
              onChange={(e) => setFormula(e.target.value)}
              className="min-h-20 w-full rounded-lg border border-ink-200 bg-white px-3 py-2 font-mono text-xs text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
              placeholder="{ev:std.landing_page_view} / {clicks}"
            />
            <p className="mt-1 text-xs text-ink-500">
              Use + − × (*) ÷ (/), números e parênteses. Em “Porcentagem”, 0,25 aparece como 25%.
            </p>
            {formula.trim() && (
              <p className={`mt-1 text-xs ${err ? "text-danger" : "text-ink-600"}`}>
                {err ?? `= ${readableFormula(formula, catalog)}`}
              </p>
            )}
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={save} disabled={pending || !name.trim() || !formula.trim() || Boolean(err)}>
              {pending ? "Salvando…" : "Salvar métrica"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
      {msg?.text && <p className={`text-xs ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}
    </div>
  );
}

/**
 * Personalização do dashboard do cliente (PM/Admin). O portal do cliente
 * espelha estes KPIs e gráficos.
 */
export function DashboardSettings({
  clientId,
  initialKpis,
  initialCharts,
  isCustom,
  events,
  eventLabels,
  customMetrics,
}: {
  clientId: string;
  initialKpis: KpiKey[];
  initialCharts: ChartSpec[];
  isCustom: boolean;
  /** Eventos que dá para escolher (padronizados + os que apareceram nos dados). */
  events: EventOption[];
  eventLabels: Record<string, string>;
  customMetrics: CustomMetricDef[];
}) {
  const [open, setOpen] = useState(false);
  const [kpis, setKpis] = useState<KpiKey[]>(initialKpis);
  const [charts, setCharts] = useState<ChartSpec[]>(initialCharts);
  const [metrics, setMetrics] = useState<CustomMetricDef[]>(customMetrics);
  const [showManager, setShowManager] = useState(false);
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const catalog = useMemo(() => buildKpiCatalog({ custom: metrics, eventLabels }), [metrics, eventLabels]);

  function save() {
    setMsg(null);
    startTransition(async () => {
      const res = await saveDashboardConfigAction(clientId, { kpis, charts });
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) setOpen(false);
    });
  }

  function reset() {
    setMsg(null);
    startTransition(async () => {
      const res = await saveDashboardConfigAction(clientId, null);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) {
        setKpis(DEFAULT_KPIS);
        setCharts(DEFAULT_CHARTS);
        setOpen(false);
      }
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="secondary" onClick={() => setOpen((v) => !v)}>
          {open ? "Fechar personalização" : "Personalizar KPIs e gráficos"}
        </Button>
        {isCustom && !open && (
          <span className="text-xs text-ink-500">Dashboard personalizado para este cliente.</span>
        )}
        {msg && !open && (
          <span className={`text-xs ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</span>
        )}
      </div>

      {open && (
        <Card className="space-y-5 p-5">
          <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs text-ink-600">
            O portal do cliente espelha este dashboard: o cliente vê os mesmos
            KPIs, gráficos e abas assim que você salvar — assim você e o cliente
            sempre olham os mesmos números.
          </p>
          <div className="grid gap-6 md:grid-cols-2">
            <KpiPicker
              selected={kpis}
              onChange={setKpis}
              catalog={catalog}
              events={events}
              onManageCustom={() => setShowManager(true)}
            />
            <ChartEditor charts={charts} onChange={setCharts} catalog={catalog} events={events} />
          </div>
          {showManager ? (
            <CustomMetricsManager
              metrics={metrics}
              catalog={catalog}
              events={events}
              onSaved={(m) =>
                setMetrics((prev) =>
                  [...prev.filter((x) => x.id !== m.id), m].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
                )
              }
              onDeleted={(id) => {
                setMetrics((prev) => prev.filter((x) => x.id !== id));
                setKpis((prev) => prev.filter((k) => k !== `cm:${id}`));
                setCharts((prev) => prev.filter((c) => c.kpi !== `cm:${id}`));
              }}
            />
          ) : (
            <button type="button" onClick={() => setShowManager(true)} className="text-xs font-medium text-brand-600 hover:underline">
              Métricas personalizadas (fórmulas) →
            </button>
          )}
          {msg && <p className={`text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={save} disabled={pending || kpis.length === 0}>
              {pending ? "Salvando…" : "Salvar"}
            </Button>
            <Button size="sm" variant="ghost" onClick={reset} disabled={pending}>
              Restaurar padrão
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
