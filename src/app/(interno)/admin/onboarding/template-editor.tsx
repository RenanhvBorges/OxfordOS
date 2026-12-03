"use client";

import { useState, useTransition } from "react";
import { Badge, Button, Card, Input, Label } from "@/components/ui";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { AREA_META } from "@/lib/tasks";
import { PHASE_META, ROLE_META, phaseLabel, roleLabel } from "@/lib/onboarding-meta";
import { ONBOARDING_PHASE, ONBOARDING_ROLE, TASK_AREA } from "@/db/schema";
import {
  deleteTemplateStepAction,
  moveTemplateStepAction,
  saveTemplateStepAction,
  setTemplateStepActiveAction,
  type TemplateActionResult,
} from "./actions";

export interface StepData {
  id: string;
  title: string;
  instructions: string | null;
  phase: string;
  responsibleRole: string;
  area: string;
  offsetDays: number;
  dependsOn: string[];
  clientVisible: boolean;
  requiresClientAction: boolean;
  clientInstructions: string | null;
  isActive: boolean;
}

const fieldCls =
  "h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";
const areaCls =
  "min-h-20 w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

/** Modelo de onboarding: etapas que viram tarefas ao iniciar o onboarding de um cliente. */
export function TemplateEditor({ steps }: { steps: StepData[] }) {
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [toDelete, setToDelete] = useState<StepData | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const titleOf = new Map(steps.map((s) => [s.id, s.title]));

  function run(fn: () => Promise<TemplateActionResult>, after?: () => void) {
    setMsg(null);
    startTransition(async () => {
      const res = await fn();
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) after?.();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink-900">Modelo de onboarding</h2>
          <p className="mt-1 max-w-xl text-sm text-ink-500">
            Cada etapa vira uma tarefa quando o onboarding de um cliente é iniciado, com prazo
            em D0 + N dias úteis e responsável tirado da Equipe do cliente. Mudanças aqui só
            valem para os próximos onboardings.
          </p>
        </div>
        {editing !== "new" && (
          <Button onClick={() => setEditing("new")}>Nova etapa</Button>
        )}
      </div>

      {msg?.text && (
        <p className={`text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p>
      )}

      {editing === "new" && (
        <StepForm
          step={null}
          all={steps}
          pending={pending}
          onCancel={() => setEditing(null)}
          onSubmit={(fd) => run(() => saveTemplateStepAction(null, fd), () => setEditing(null))}
        />
      )}

      {ONBOARDING_PHASE.map((phase) => {
        const inPhase = steps.filter((s) => s.phase === phase);
        if (inPhase.length === 0) return null;
        return (
          <section key={phase}>
            <h3 className="mb-2 text-sm font-semibold text-ink-700">
              {PHASE_META[phase].label}{" "}
              <span className="font-normal text-ink-400">{inPhase.length}</span>
            </h3>
            <Card className="divide-y divide-ink-100 p-0">
              {inPhase.map((s) => {
                const idx = steps.findIndex((x) => x.id === s.id);
                return editing === s.id ? (
                  <div key={s.id} className="p-4">
                    <StepForm
                      step={s}
                      all={steps}
                      pending={pending}
                      onCancel={() => setEditing(null)}
                      onSubmit={(fd) =>
                        run(() => saveTemplateStepAction(s.id, fd), () => setEditing(null))
                      }
                    />
                  </div>
                ) : (
                  <div
                    key={s.id}
                    className={`flex flex-wrap items-start justify-between gap-3 p-4 ${s.isActive ? "" : "opacity-60"}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink-900">{s.title}</p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        <Badge color="brand">{roleLabel(s.responsibleRole)}</Badge>
                        <Badge>D+{s.offsetDays} úteis</Badge>
                        <Badge>{AREA_META[s.area as keyof typeof AREA_META]?.label ?? s.area}</Badge>
                        {s.clientVisible && <Badge color="green">No portal</Badge>}
                        {s.requiresClientAction && <Badge color="amber">Depende do cliente</Badge>}
                        {!s.isActive && <Badge color="red">Desativada</Badge>}
                      </div>
                      {s.dependsOn.length > 0 && (
                        <p className="mt-1.5 text-xs text-ink-500">
                          Depende de: {s.dependsOn.map((d) => titleOf.get(d) ?? "—").join("; ")}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending || idx === 0}
                        onClick={() => run(() => moveTemplateStepAction(s.id, "up"))}
                        aria-label="Subir"
                      >
                        ↑
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending || idx === steps.length - 1}
                        onClick={() => run(() => moveTemplateStepAction(s.id, "down"))}
                        aria-label="Descer"
                      >
                        ↓
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setEditing(s.id)}>
                        Editar
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={pending}
                        onClick={() => run(() => setTemplateStepActiveAction(s.id, !s.isActive))}
                      >
                        {s.isActive ? "Desativar" : "Ativar"}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setToDelete(s)}>
                        Excluir
                      </Button>
                    </div>
                  </div>
                );
              })}
            </Card>
          </section>
        );
      })}

      {steps.length === 0 && editing !== "new" && (
        <Card className="p-10 text-center text-sm text-ink-500">
          O modelo está vazio. Adicione a primeira etapa.
        </Card>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        title="Excluir etapa do modelo?"
        confirmLabel="Excluir"
        confirmVariant="danger"
        pending={pending}
        pendingLabel="Excluindo…"
        onCancel={() => setToDelete(null)}
        onConfirm={() =>
          toDelete && run(() => deleteTemplateStepAction(toDelete.id), () => setToDelete(null))
        }
      >
        <p className="text-sm text-ink-600">
          “{toDelete?.title}” sai do modelo e das dependências das outras etapas. Onboardings já
          iniciados não mudam. Se quiser só deixar de usar por enquanto, prefira desativar.
        </p>
      </ConfirmDialog>
    </div>
  );
}

function StepForm({
  step,
  all,
  pending,
  onSubmit,
  onCancel,
}: {
  step: StepData | null;
  all: StepData[];
  pending: boolean;
  onSubmit: (fd: FormData) => void;
  onCancel: () => void;
}) {
  const [visible, setVisible] = useState(step?.clientVisible ?? false);
  const others = all.filter((s) => s.id !== step?.id);

  return (
    <Card className="p-5">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(new FormData(e.currentTarget));
        }}
      >
        <h3 className="text-sm font-semibold text-ink-900">
          {step ? "Editar etapa" : "Nova etapa"}
        </h3>
        <div>
          <Label htmlFor="title">Título</Label>
          <Input id="title" name="title" defaultValue={step?.title} required maxLength={200} />
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <Label htmlFor="phase">Fase</Label>
            <select id="phase" name="phase" defaultValue={step?.phase ?? "kickoff"} className={fieldCls}>
              {ONBOARDING_PHASE.map((p) => (
                <option key={p} value={p}>
                  {phaseLabel(p)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="responsibleRole">Responsável</Label>
            <select
              id="responsibleRole"
              name="responsibleRole"
              defaultValue={step?.responsibleRole ?? "pm"}
              className={fieldCls}
            >
              {ONBOARDING_ROLE.map((r) => (
                <option key={r} value={r}>
                  {ROLE_META[r].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="area">Área</Label>
            <select id="area" name="area" defaultValue={step?.area ?? "geral"} className={fieldCls}>
              {TASK_AREA.map((a) => (
                <option key={a} value={a}>
                  {AREA_META[a].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="offsetDays">Prazo (D+N úteis)</Label>
            <Input
              id="offsetDays"
              name="offsetDays"
              type="number"
              min={0}
              max={365}
              defaultValue={step?.offsetDays ?? 0}
              required
            />
          </div>
        </div>
        <div>
          <Label htmlFor="instructions">Como fazer (equipe interna)</Label>
          <textarea
            id="instructions"
            name="instructions"
            defaultValue={step?.instructions ?? ""}
            className={areaCls}
          />
        </div>
        {others.length > 0 && (
          <div>
            <Label>Só começa depois de</Label>
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-ink-200 p-3">
              {others.map((o) => (
                <label key={o.id} className="flex items-start gap-2 text-sm text-ink-800">
                  <input
                    type="checkbox"
                    name="dependsOn"
                    value={o.id}
                    defaultChecked={step?.dependsOn.includes(o.id)}
                    className="mt-0.5"
                  />
                  <span>
                    {o.title} <span className="text-xs text-ink-400">· {phaseLabel(o.phase)}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="space-y-2 rounded-lg bg-ink-50 p-3">
          <label className="flex items-center gap-2 text-sm text-ink-800">
            <input
              type="checkbox"
              name="clientVisible"
              checked={visible}
              onChange={(e) => setVisible(e.target.checked)}
            />
            Mostrar no portal do cliente (só acompanhamento)
          </label>
          {visible && (
            <>
              <label className="flex items-center gap-2 text-sm text-ink-800">
                <input
                  type="checkbox"
                  name="requiresClientAction"
                  defaultChecked={step?.requiresClientAction}
                />
                Depende de uma ação do cliente (aparece em “O que precisamos de você”)
              </label>
              <div>
                <Label htmlFor="clientInstructions">Instruções para o cliente</Label>
                <textarea
                  id="clientInstructions"
                  name="clientInstructions"
                  defaultValue={step?.clientInstructions ?? ""}
                  className={areaCls}
                  placeholder="Ex.: passo a passo para liberar o acesso."
                />
              </div>
            </>
          )}
        </div>
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Salvando…" : "Salvar etapa"}
          </Button>
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}
