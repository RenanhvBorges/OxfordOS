"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Label, Card } from "@/components/ui";
import { AREA_META, RECURRENCE_META } from "@/lib/tasks";
import { TASK_AREA, RECURRENCE } from "@/db/schema";
import {
  createTaskAction,
  updateTaskAction,
} from "@/app/(interno)/tarefas/actions";

export interface TaskFormOption {
  id: string;
  name: string;
}

export interface TaskDefaults {
  title?: string;
  description?: string | null;
  objective?: string | null;
  assigneeId?: string | null;
  /** Responsável agente de IA (exclusivo com assigneeId). */
  assigneeAgentId?: string | null;
  clientId?: string | null;
  area?: string;
  platform?: string | null;
  startDate?: string | null; // yyyy-MM-ddTHH:mm (Brasília)
  dueDate?: string | null; // yyyy-MM-ddTHH:mm (Brasília)
  recurrence?: string;
  briefing?: string | null;
  budget?: string | null;
  requiresClientApproval?: boolean;
}

const fieldCls =
  "h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";
const areaCls =
  "min-h-24 w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

function Section({
  letter,
  word,
  hint,
  children,
}: {
  letter: string;
  word: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-4">
      <div className="flex flex-col items-center">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 font-display text-lg text-brand-600">
          {letter}
        </div>
        <div className="mt-1 w-px flex-1 bg-ink-100" />
      </div>
      <div className="pb-2">
        <p className="text-sm font-semibold text-ink-800">
          {word} <span className="font-normal text-ink-400">— {hint}</span>
        </p>
        <div className="mt-2 space-y-3">{children}</div>
      </div>
    </div>
  );
}

export function TaskForm({
  mode,
  taskId,
  defaults,
  clients,
  users,
  agents = [],
  canReassign = true,
}: {
  mode: "create" | "edit";
  taskId?: string;
  defaults?: TaskDefaults;
  clients: TaskFormOption[];
  users: TaskFormOption[];
  /** Agentes de IA que podem ser responsáveis (os do próprio usuário e o atual da tarefa). */
  agents?: TaskFormOption[];
  /** Edição: só superiores trocam o responsável (o campo fica travado). */
  canReassign?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const d = defaults ?? {};

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setOk(null);
    const form = new FormData(e.currentTarget);
    startTransition(async () => {
      const res =
        mode === "create"
          ? await createTaskAction(form)
          : await updateTaskAction(taskId!, form);
      if (!res.ok) {
        setError(res.error ?? "Não foi possível salvar.");
        return;
      }
      if (mode === "create" && res.id) {
        router.push("/tarefas/" + res.id);
      } else {
        setOk(res.message ?? "Salvo.");
        router.refresh();
      }
    });
  }

  return (
    <Card className="p-6">
      <form onSubmit={onSubmit} className="space-y-2">
        <Section letter="W" word="What (o quê)" hint="título e descrição">
          <div>
            <Label htmlFor="title">Título *</Label>
            <Input
              id="title"
              name="title"
              required
              defaultValue={d.title ?? ""}
              placeholder="Ex: Criar 3 criativos para campanha de captação"
            />
          </div>
          <textarea
            name="description"
            defaultValue={d.description ?? ""}
            placeholder="Descrição da tarefa"
            className={areaCls}
          />
        </Section>

        <Section letter="W" word="Why (por quê)" hint="objetivo/motivo">
          <Input
            name="objective"
            defaultValue={d.objective ?? ""}
            placeholder="Ex: melhorar CTR / manutenção de rotina"
          />
        </Section>

        <Section letter="W" word="Who (quem)" hint="responsável">
          {/* Travado: select desabilitado não é enviado, e o servidor mantém o responsável. */}
          <select
            name="assigneeId"
            defaultValue={d.assigneeAgentId ? `agent:${d.assigneeAgentId}` : (d.assigneeId ?? "")}
            className={fieldCls}
            disabled={!canReassign}
          >
            <option value="">— A definir —</option>
            <optgroup label="Pessoas">
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </optgroup>
            {agents.length > 0 && (
              <optgroup label="Agentes de IA">
                {agents.map((a) => (
                  <option key={a.id} value={`agent:${a.id}`}>
                    {a.name} (agente)
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {agents.length > 0 && (
            <p className="text-xs text-ink-400">
              Agente de IA responsável executa a tarefa sozinho na data de início (precisa de cliente vinculado a ele) e
              a conclui ao terminar.
            </p>
          )}
          {!canReassign && (
            <p className="text-xs text-ink-400">
              Só o PM ou um administrador pode passar esta tarefa para outra
              pessoa.
            </p>
          )}
        </Section>

        <Section letter="W" word="Where (onde)" hint="cliente, área e plataforma">
          <select name="clientId" defaultValue={d.clientId ?? ""} className={fieldCls}>
            <option value="">— Projeto interno (sem cliente) —</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <select name="area" defaultValue={d.area ?? "geral"} className={fieldCls}>
              {TASK_AREA.map((a) => (
                <option key={a} value={a}>
                  {AREA_META[a].label}
                </option>
              ))}
            </select>
            <Input
              name="platform"
              defaultValue={d.platform ?? ""}
              placeholder="Plataforma (Meta, Google…)"
            />
          </div>
        </Section>

        <Section letter="W" word="When (quando)" hint="início, prazo e recorrência">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="startDate">Início</Label>
              <input
                id="startDate"
                type="datetime-local"
                name="startDate"
                defaultValue={d.startDate ?? ""}
                className={fieldCls}
              />
            </div>
            <div>
              <Label htmlFor="dueDate">Prazo (fim)</Label>
              <input
                id="dueDate"
                type="datetime-local"
                name="dueDate"
                defaultValue={d.dueDate ?? ""}
                className={fieldCls}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <select
              name="recurrence"
              defaultValue={d.recurrence ?? "nenhuma"}
              className={fieldCls}
            >
              {RECURRENCE.map((r) => (
                <option key={r} value={r}>
                  {RECURRENCE_META[r].label}
                </option>
              ))}
            </select>
          </div>
        </Section>

        <Section letter="H" word="How (como)" hint="briefing de execução">
          <textarea
            name="briefing"
            defaultValue={d.briefing ?? ""}
            placeholder="Instruções e briefing"
            className={areaCls}
          />
        </Section>

        <Section letter="H" word="How much (quanto)" hint="verba envolvida (opcional)">
          <Input
            name="budget"
            defaultValue={d.budget ?? ""}
            placeholder="Ex: R$ 1.500"
          />
        </Section>

        <label className="flex cursor-pointer items-center gap-2 pl-[52px] text-sm text-ink-700">
          <input
            type="checkbox"
            name="requiresClientApproval"
            defaultChecked={d.requiresClientApproval ?? false}
            className="h-4 w-4 rounded border-ink-300"
          />
          Requer aprovação do cliente
        </label>

        {error && (
          <p className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}
        {ok && (
          <p className="rounded-lg bg-success-bg px-3 py-2 text-sm text-success">
            {ok}
          </p>
        )}

        <div className="flex gap-3 pt-2">
          <Button type="submit" disabled={pending}>
            {pending
              ? "Salvando…"
              : mode === "create"
                ? "Criar tarefa"
                : "Salvar alterações"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => router.back()}
          >
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}
