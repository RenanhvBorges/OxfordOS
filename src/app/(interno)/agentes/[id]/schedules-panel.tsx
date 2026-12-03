"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, Card, Input, Label } from "@/components/ui";
import {
  DEFAULT_PRESET,
  FREQ_LABEL,
  TIMEZONES,
  WEEKDAYS,
  cronToPreset,
  describeCron,
  formatInTz,
  fmtUntil,
  presetToCron,
  type Freq,
  type Preset,
} from "@/lib/agents/schedule-format";
import type { ScheduleDTO } from "@/lib/agents/schedule-service";
import {
  createScheduleAction,
  deleteScheduleAction,
  previewScheduleAction,
  runScheduleNowAction,
  toggleScheduleAction,
  updateScheduleAction,
} from "./actions";

type Msg = { ok: boolean; text: string } | null;
interface ClientOption {
  id: string;
  name: string;
}

const textareaCls =
  "w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";
const selectCls = "h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm";

export function SchedulesPanel({
  agentId,
  schedules,
  clients,
}: {
  agentId: string;
  schedules: ScheduleDTO[];
  clients: ClientOption[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<ScheduleDTO | "novo" | null>(null);
  const [msgs, setMsgs] = useState<Record<string, Msg>>({});
  const [runningId, setRunningId] = useState<string | null>(null);

  function act(id: string, fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) {
    setMsgs((m) => ({ ...m, [id]: null }));
    startTransition(async () => {
      const res = await fn();
      setMsgs((m) => ({ ...m, [id]: { ok: res.ok, text: res.error ?? res.message ?? "" } }));
      setRunningId(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-500">
          Tarefas que o agente executa sozinho, num horário definido. O resultado vai para o log
          e, se você quiser, para uma notificação e para o chat de um cliente.
        </p>
        {editing === null && <Button onClick={() => setEditing("novo")}>Novo agendamento</Button>}
      </div>

      {editing !== null && (
        <ScheduleForm
          key={editing === "novo" ? "novo" : editing.id}
          agentId={agentId}
          schedule={editing === "novo" ? null : editing}
          clients={clients}
          onDone={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}

      {schedules.length === 0 && editing === null ? (
        <Card className="p-8 text-center text-sm text-ink-500">Nenhum agendamento ainda.</Card>
      ) : (
        <div className="space-y-3">
          {schedules.map((s) => (
            <Card key={s.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-ink-900">{s.name}</h3>
                    {s.enabled ? <Badge color="green">Ativo</Badge> : <Badge>Pausado</Badge>}
                    {s.kind === "uma_vez" && <Badge color="amber">Uma vez</Badge>}
                  </div>
                  <p className="mt-1 text-sm text-ink-600">
                    {s.kind === "uma_vez" && s.runAtLocal
                      ? `Em ${s.runAtLocal.replace("T", " às ")}`
                      : describeCron(s.cron ?? "")}{" "}
                    · {TIMEZONES.find((t) => t.id === s.timezone)?.label ?? s.timezone}
                  </p>
                  <p className="mt-1 text-xs text-ink-500">
                    Próxima:{" "}
                    {s.nextRunAt ? (
                      <>
                        {formatInTz(s.nextRunAt, s.timezone)}{" "}
                        <span className="font-medium text-ink-700" suppressHydrationWarning>
                          ({fmtUntil(s.nextRunAt)})
                        </span>
                      </>
                    ) : (
                      "—"
                    )}{" "}
                    · Última:{" "}
                    {s.lastRunAt ? formatInTz(s.lastRunAt, s.timezone) : "nunca"}
                  </p>
                  <p className="mt-1 text-xs text-ink-500">
                    Entrega: log
                    {s.notifyOwner && " · notificação"}
                    {s.chatClientName && ` · chat de ${s.chatClientName}`}
                  </p>
                  <p className="mt-2 line-clamp-2 whitespace-pre-wrap text-sm text-ink-700">{s.prompt}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => {
                      setRunningId(s.id);
                      act(s.id, () => runScheduleNowAction(agentId, s.id));
                    }}
                  >
                    {runningId === s.id ? "Executando…" : "Executar agora"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => act(s.id, () => toggleScheduleAction(agentId, s.id, !s.enabled))}
                  >
                    {s.enabled ? "Pausar" : "Ativar"}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => setEditing(s)}>
                    Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => {
                      if (!confirm(`Excluir o agendamento "${s.name}"?`)) return;
                      act(s.id, () => deleteScheduleAction(agentId, s.id));
                    }}
                  >
                    Excluir
                  </Button>
                </div>
              </div>
              {msgs[s.id] && (
                <p className={`mt-2 text-sm ${msgs[s.id]!.ok ? "text-success" : "text-danger"}`}>{msgs[s.id]!.text}</p>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function ScheduleForm({
  agentId,
  schedule,
  clients,
  onDone,
}: {
  agentId: string;
  schedule: ScheduleDTO | null;
  clients: ClientOption[];
  onDone: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [preset, setPreset] = useState<Preset>(
    schedule?.kind === "uma_vez" ? { ...DEFAULT_PRESET, freq: "uma_vez" } : cronToPreset(schedule?.cron ?? null),
  );
  const [runAtLocal, setRunAtLocal] = useState(schedule?.runAtLocal ?? "");
  const [timezone, setTimezone] = useState(schedule?.timezone ?? TIMEZONES[0].id);
  const [preview, setPreview] = useState<{ ok: boolean; lines: string[] } | null>(null);
  const previewSeq = useRef(0);
  const cron = presetToCron(preset);

  // Recalcula a prévia a cada mudança feita pelo usuário (chamado nos handlers, não em efeito).
  function refreshPreview(p: Preset, tz: string, at: string) {
    const seq = ++previewSeq.current;
    previewScheduleAction({
      kind: p.freq === "uma_vez" ? "uma_vez" : "recorrente",
      cron: presetToCron(p),
      runAtLocal: at,
      timezone: tz,
    }).then((res) => {
      if (seq !== previewSeq.current) return; // resposta antiga: já houve outra mudança
      setPreview(res.ok ? { ok: true, lines: res.runs } : { ok: false, lines: [res.error] });
    });
  }
  const set = <K extends keyof Preset>(k: K, v: Preset[K]) => {
    const next = { ...preset, [k]: v };
    setPreset(next);
    refreshPreview(next, timezone, runAtLocal);
  };
  function changeTimezone(tz: string) {
    setTimezone(tz);
    refreshPreview(preset, tz, runAtLocal);
  }
  function changeRunAt(v: string) {
    setRunAtLocal(v);
    refreshPreview(preset, timezone, v);
  }

  // Prévia inicial ao abrir o formulário (a resposta chega de forma assíncrona).
  useEffect(() => {
    refreshPreview(preset, timezone, runAtLocal);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const input = {
      name: String(data.get("name") ?? ""),
      prompt: String(data.get("prompt") ?? ""),
      kind: preset.freq === "uma_vez" ? "uma_vez" : "recorrente",
      cron,
      runAtLocal,
      timezone,
      enabled: data.get("enabled") === "on",
      notifyOwner: data.get("notifyOwner") === "on",
      chatClientId: String(data.get("chatClientId") ?? ""),
      allowActions: data.get("allowActions") === "on",
    };
    setMsg(null);
    startTransition(async () => {
      const res = schedule
        ? await updateScheduleAction(agentId, schedule.id, input)
        : await createScheduleAction(agentId, input);
      if (res.ok) onDone();
      else setMsg({ ok: false, text: res.error ?? "" });
    });
  }

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4">
        <h3 className="font-semibold text-ink-900">{schedule ? "Editar agendamento" : "Novo agendamento"}</h3>
        <div>
          <Label htmlFor="s-name">Nome</Label>
          <Input id="s-name" name="name" required maxLength={80} defaultValue={schedule?.name} placeholder="Ex: Resumo diário das campanhas" />
        </div>
        <div>
          <Label htmlFor="s-prompt">O que o agente deve fazer</Label>
          <textarea
            id="s-prompt"
            name="prompt"
            required
            rows={5}
            defaultValue={schedule?.prompt}
            className={textareaCls}
            placeholder="Instrução enviada ao agente a cada execução..."
          />
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <Label htmlFor="s-freq">Frequência</Label>
            <select id="s-freq" value={preset.freq} onChange={(e) => set("freq", e.target.value as Freq)} className={selectCls}>
              {(Object.keys(FREQ_LABEL) as Freq[]).map((f) => (
                <option key={f} value={f}>
                  {FREQ_LABEL[f]}
                </option>
              ))}
            </select>
          </div>

          {preset.freq === "hora" && (
            <div>
              <Label htmlFor="s-min">No minuto</Label>
              <Input id="s-min" type="number" min={0} max={59} value={preset.minute} onChange={(e) => set("minute", e.target.value)} />
            </div>
          )}
          {["diaria", "uteis", "semanal", "mensal"].includes(preset.freq) && (
            <div>
              <Label htmlFor="s-time">Horário</Label>
              <Input id="s-time" type="time" required value={preset.time} onChange={(e) => set("time", e.target.value)} />
            </div>
          )}
          {preset.freq === "semanal" && (
            <div>
              <Label htmlFor="s-dow">Dia da semana</Label>
              <select id="s-dow" value={preset.weekday} onChange={(e) => set("weekday", e.target.value)} className={selectCls}>
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={String(i)}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          )}
          {preset.freq === "mensal" && (
            <div>
              <Label htmlFor="s-dom">Dia do mês</Label>
              <Input id="s-dom" type="number" min={1} max={31} value={preset.monthDay} onChange={(e) => set("monthDay", e.target.value)} />
            </div>
          )}
          {preset.freq === "uma_vez" && (
            <div>
              <Label htmlFor="s-at">Data e hora</Label>
              <Input id="s-at" type="datetime-local" required value={runAtLocal} onChange={(e) => changeRunAt(e.target.value)} />
            </div>
          )}
          {preset.freq === "cron" && (
            <div>
              <Label htmlFor="s-cron">Cron (min hora dia mês dia-semana)</Label>
              <Input id="s-cron" className="font-mono" value={preset.customCron} onChange={(e) => set("customCron", e.target.value)} placeholder="0 9 * * 1-5" />
            </div>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <Label htmlFor="s-tz">Fuso horário</Label>
            <select id="s-tz" value={timezone} onChange={(e) => changeTimezone(e.target.value)} className={selectCls}>
              {TIMEZONES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="s-client">Postar o resultado no chat do cliente</Label>
            <select id="s-client" name="chatClientId" defaultValue={schedule?.chatClientId ?? ""} className={selectCls}>
              <option value="">— não postar —</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-ink-500">Só a equipe Oxford vê esse chat. O cliente não vê.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6 text-sm text-ink-700">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="enabled" defaultChecked={schedule?.enabled ?? true} /> Ativo
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="notifyOwner" defaultChecked={schedule?.notifyOwner ?? true} /> Notificar-me
          </label>
          <label className="flex items-center gap-2" title="Só vale se o agente tiver ações habilitadas. Sem ninguém acompanhando: use com a simulação ligada até validar.">
            <input type="checkbox" name="allowActions" defaultChecked={schedule?.allowActions ?? false} /> Permitir ações nas plataformas
          </label>
        </div>
        {preview && (
          <div className={`rounded-lg px-3 py-2 text-sm ${preview.ok ? "bg-ink-50 text-ink-700" : "bg-danger-bg text-danger"}`}>
            {preview.ok ? (
              <>
                <p className="text-xs font-medium uppercase text-ink-400">Próximas execuções</p>
                <ul className="mt-1 space-y-0.5">
                  {preview.lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </>
            ) : (
              preview.lines[0]
            )}
          </div>
        )}
        <p className="text-xs text-ink-500">
          Intervalo mínimo entre execuções: 1 hora. O agendador roda a cada ~5 minutos, então o
          horário pode atrasar alguns minutos.
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? "Salvando..." : schedule ? "Salvar" : "Criar agendamento"}
          </Button>
          <Button type="button" variant="ghost" onClick={onDone} disabled={pending}>
            Cancelar
          </Button>
          {msg && <p className={`text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}
        </div>
      </form>
    </Card>
  );
}
