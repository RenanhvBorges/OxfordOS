"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Button, Input, Card, Badge } from "@/components/ui";
import { TaskForm, type TaskDefaults, type TaskFormOption } from "@/components/task-form";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { TaskCard, type TaskCardData } from "@/components/task-card";
import { STATUS_META, AREA_META, allowedTransitions } from "@/lib/tasks";
import type { TaskStatus, TaskArea } from "@/db/schema";
import {
  changeStatusAction,
  addLinkAction,
  removeLinkAction,
  createTaskAction,
  deleteTaskAction,
  rerunAgentTaskAction,
} from "../actions";
import { raiseSosAction } from "../sos-actions";
import {
  createDeliverableAction,
  sendDeliverableAction,
} from "../deliverable-actions";
import { TZ } from "@/lib/dates";
import { Markdown } from "@/components/markdown";

interface LinkRow {
  id: string;
  url: string;
  title: string | null;
}
interface SosRow {
  id: string;
  theme: string;
  description: string | null;
  status: string;
  resolution: string | null;
  requesterName: string | null;
  resolverName: string | null;
  createdAt: string;
}
interface DeliverableRow {
  id: string;
  title: string;
  description: string | null;
  status: string;
  links: { url: string; title: string | null }[];
}
interface ActivityRow {
  id: string;
  action: string;
  detail: string | null;
  createdAt: string;
  userName: string | null;
}

const ACTION_LABELS: Record<string, string> = {
  agente_executou: "executou a tarefa e entregou",
  agente_falhou: "não conseguiu executar a tarefa",
  criou: "criou a tarefa",
  editou: "editou a tarefa",
  mudou_status: "mudou o status",
  adicionou_link: "adicionou um link",
  removeu_link: "removeu um link",
  acionou_sos: "acionou um SOS",
  resolveu_sos: "resolveu um SOS",
  auditou: "auditou a entrega",
  enviou_aprovacao: "enviou para aprovação do cliente",
  cliente_aprovou: "— cliente APROVOU",
  cliente_reprovou: "— cliente REPROVOU",
  reprovou: "reprovou a entrega",
  atribuiu: "trocou o responsável",
};

export function TaskDetailClient({
  taskId,
  status,
  requiresClientApproval,
  defaults,
  detailFields,
  subtasks,
  links,
  activity,
  clients,
  users,
  agents,
  agentInfo,
  canMutate,
  canReassign,
  canDelete,
  sos,
  hasClient,
  canCreateDeliverable,
  canSendDeliverable,
  deliverables,
}: {
  taskId: string;
  status: TaskStatus;
  requiresClientApproval: boolean;
  defaults: TaskDefaults;
  detailFields: { label: string; value: string | null }[];
  subtasks: TaskCardData[];
  links: LinkRow[];
  activity: ActivityRow[];
  clients: TaskFormOption[];
  users: TaskFormOption[];
  agents: TaskFormOption[];
  agentInfo: { name: string; startedAt: string | null; canRerun: boolean } | null;
  canMutate: boolean;
  canReassign: boolean;
  canDelete: boolean;
  sos: SosRow[];
  hasClient: boolean;
  canCreateDeliverable: boolean;
  canSendDeliverable: boolean;
  deliverables: DeliverableRow[];
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <div className="space-y-4">
        <button
          onClick={() => setEditing(false)}
          className="text-sm text-brand-600 hover:underline"
        >
          ← Voltar ao detalhe
        </button>
        <TaskForm
          mode="edit"
          taskId={taskId}
          defaults={defaults}
          clients={clients}
          users={users}
          agents={agents}
          canReassign={canReassign}
        />
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      {/* Coluna principal */}
      <div className="space-y-6">
        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink-700">Detalhes (5W2H)</h2>
            {canMutate && (
              <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                Editar
              </Button>
            )}
          </div>
          <dl className="space-y-3">
            {detailFields.map((f) => (
              <div key={f.label} className="grid grid-cols-[110px_1fr] gap-3">
                <dt className="text-xs font-medium uppercase tracking-wide text-ink-400">
                  {f.label}
                </dt>
                <dd className="text-sm text-ink-800">
                  {f.value || <span className="text-ink-300">—</span>}
                </dd>
              </div>
            ))}
          </dl>
        </Card>

        <SubtasksPanel
          parentId={taskId}
          subtasks={subtasks}
          canMutate={canMutate}
        />

        <LinksPanel taskId={taskId} links={links} canMutate={canMutate} />

        <DeliverablesPanel
          taskId={taskId}
          deliverables={deliverables}
          hasClient={hasClient}
          canCreate={canCreateDeliverable}
          canSend={canSendDeliverable}
        />

        <SosPanel taskId={taskId} sos={sos} canRaise={canMutate} />
      </div>

      {/* Coluna lateral */}
      <div className="space-y-6">
        {agentInfo && <AgentPanel taskId={taskId} info={agentInfo} />}

        <StatusControl
          taskId={taskId}
          status={status}
          requiresClientApproval={requiresClientApproval}
          canMutate={canMutate}
        />

        <Card className="p-6">
          <h2 className="mb-3 text-sm font-semibold text-ink-700">Atividade</h2>
          {activity.length === 0 ? (
            <p className="text-sm text-ink-400">Sem registros.</p>
          ) : (
            <ul className="space-y-3">
              {activity.map((a) => (
                <li key={a.id} className="text-sm">
                  <p className="text-ink-700">
                    <span className="font-medium">
                      {a.userName ?? (a.action.startsWith("agente_") ? "Agente de IA" : "Alguém")}
                    </span>{" "}
                    {ACTION_LABELS[a.action] ?? a.action}
                    {a.detail && a.action !== "agente_executou" ? ` — ${a.detail}` : ""}
                  </p>
                  {a.detail && a.action === "agente_executou" && (
                    <Markdown className="mt-1 text-ink-700">{a.detail}</Markdown>
                  )}
                  <p className="text-xs text-ink-400">
                    {new Intl.DateTimeFormat("pt-BR", {
    timeZone: TZ,
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    }).format(new Date(a.createdAt))}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {canDelete && <DangerZone taskId={taskId} />}
      </div>
    </div>
  );
}

function AgentPanel({
  taskId,
  info,
}: {
  taskId: string;
  info: { name: string; startedAt: string | null; canRerun: boolean };
}) {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <Card className="space-y-2 p-6">
      <h2 className="text-sm font-semibold text-ink-700">Agente responsável</h2>
      <p className="text-sm text-ink-800">{info.name}</p>
      <p className="text-xs text-ink-500">
        {info.startedAt
          ? `Execução iniciada em ${new Intl.DateTimeFormat("pt-BR", {
              timeZone: TZ,
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            }).format(new Date(info.startedAt))}.`
          : "Executa na data de início da tarefa (a verificação roda a cada poucos minutos)."}
      </p>
      {info.canRerun && (
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() => {
            setMsg(null);
            startTransition(async () => {
              const res = await rerunAgentTaskAction(taskId);
              setMsg({ ok: res.ok, text: res.ok ? (res.message ?? "Executado.") : (res.error ?? "Erro.") });
            });
          }}
        >
          {pending ? "Executando…" : info.startedAt ? "Executar de novo" : "Executar agora"}
        </Button>
      )}
      {msg && <p className={`text-xs ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}
    </Card>
  );
}

function StatusControl({
  taskId,
  status,
  requiresClientApproval,
  canMutate,
}: {
  taskId: string;
  status: TaskStatus;
  requiresClientApproval: boolean;
  canMutate: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Reprovar abre o pop-up pedindo o motivo (obrigatório).
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const next = allowedTransitions(status, requiresClientApproval);

  function change(to: TaskStatus, motivo?: string) {
    if (to === "reprovada" && motivo === undefined) {
      setReason("");
      setRejecting(true);
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await changeStatusAction(taskId, to, motivo);
      setRejecting(false);
      if (!res.ok) setError(res.error ?? "Falha.");
    });
  }

  return (
    <Card className="p-6">
      <h2 className="mb-3 text-sm font-semibold text-ink-700">Status</h2>
      <ConfirmDialog
        open={rejecting}
        title="Reprovar entrega"
        confirmLabel="Reprovar"
        confirmVariant="danger"
        pending={pending}
        confirmDisabled={!reason.trim()}
        onConfirm={() => change("reprovada", reason.trim())}
        onCancel={() => setRejecting(false)}
      >
        <label htmlFor="motivo-reprovacao" className="block font-medium text-ink-700">
          Motivo da reprovação *
        </label>
        <textarea
          id="motivo-reprovacao"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="O que precisa ser ajustado?"
          autoFocus
          className="min-h-24 w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
        />
        <p className="text-xs text-ink-400">O motivo fica registrado na atividade da tarefa.</p>
      </ConfirmDialog>
      <div className="mb-4">
        <Badge color={STATUS_META[status].color}>
          {STATUS_META[status].label}
        </Badge>
      </div>
      {canMutate ? (
        next.length === 0 ? (
          <p className="text-sm text-ink-400">Sem transições disponíveis.</p>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-ink-400">Mover para:</p>
            {next.map((s) => (
              <Button
                key={s}
                size="sm"
                variant={s === "concluida" || s === "aprovada" ? "primary" : "secondary"}
                onClick={() => change(s)}
                disabled={pending}
              >
                {STATUS_META[s].label}
              </Button>
            ))}
          </div>
        )
      ) : (
        <p className="text-sm text-ink-400">
          Você não pode alterar esta tarefa.
        </p>
      )}
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </Card>
  );
}

function SubtasksPanel({
  parentId,
  subtasks,
  canMutate,
}: {
  parentId: string;
  subtasks: TaskCardData[];
  canMutate: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);

  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError(null);
    const form = new FormData();
    form.set("title", title.trim());
    form.set("parentTaskId", parentId);
    startTransition(async () => {
      const res = await createTaskAction(form);
      if (!res.ok) setError(res.error ?? "Falha.");
      else setTitle("");
    });
  }

  return (
    <Card className="p-6">
      <h2 className="mb-3 text-sm font-semibold text-ink-700">
        Subtarefas ({subtasks.length})
      </h2>
      {subtasks.length > 0 && (
        <div className="mb-3 space-y-2">
          {subtasks.map((s) => (
            <TaskCard key={s.id} task={s} showAssignee />
          ))}
        </div>
      )}
      {canMutate && (
        <form onSubmit={add} className="flex gap-2">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Nova subtarefa…"
          />
          <Button type="submit" size="sm" disabled={pending || !title.trim()}>
            Adicionar
          </Button>
        </form>
      )}
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </Card>
  );
}

function LinksPanel({
  taskId,
  links,
  canMutate,
}: {
  taskId: string;
  links: LinkRow[];
  canMutate: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);

  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    setError(null);
    startTransition(async () => {
      const res = await addLinkAction(taskId, url, title);
      if (!res.ok) setError(res.error ?? "Falha.");
      else {
        setUrl("");
        setTitle("");
      }
    });
  }

  function remove(linkId: string) {
    startTransition(async () => {
      await removeLinkAction(taskId, linkId);
    });
  }

  return (
    <Card className="p-6">
      <h2 className="mb-1 text-sm font-semibold text-ink-700">
        Links & mídia ({links.length})
      </h2>
      <p className="mb-3 text-xs text-ink-400">
        Criativos e arquivos ficam no Google Drive — cole o link aqui.
      </p>
      {links.length > 0 && (
        <ul className="mb-3 space-y-1.5">
          {links.map((l) => (
            <li
              key={l.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-ink-100 px-3 py-2"
            >
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 truncate text-sm text-brand-600 hover:underline"
              >
                {l.title || l.url}
              </a>
              {canMutate && (
                <button
                  onClick={() => remove(l.id)}
                  className="shrink-0 text-xs text-ink-400 hover:text-danger"
                >
                  remover
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canMutate && (
        <form onSubmit={add} className="space-y-2">
          <Input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://drive.google.com/…"
          />
          <div className="flex gap-2">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Rótulo (opcional)"
            />
            <Button type="submit" size="sm" disabled={pending || !url.trim()}>
              Adicionar
            </Button>
          </div>
        </form>
      )}
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </Card>
  );
}

const DELIV_STATUS_META: Record<
  string,
  { label: string; color: "slate" | "amber" | "green" | "red" }
> = {
  rascunho: { label: "Rascunho", color: "slate" },
  pendente: { label: "Aguardando cliente", color: "amber" },
  aprovado: { label: "Aprovado", color: "green" },
  reprovado: { label: "Reprovado", color: "red" },
};

function DeliverablesPanel({
  taskId,
  deliverables,
  hasClient,
  canCreate,
  canSend,
}: {
  taskId: string;
  deliverables: DeliverableRow[];
  hasClient: boolean;
  canCreate: boolean;
  canSend: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState<{ url: string; title: string }[]>([
    { url: "", title: "" },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    const form = new FormData(e.currentTarget);
    // Adiciona os links do estado
    links.forEach((l) => {
      if (l.url.trim()) {
        form.append("linkUrl", l.url.trim());
        form.append("linkTitle", l.title.trim());
      }
    });
    const el = e.currentTarget;
    startTransition(async () => {
      const res = await createDeliverableAction(taskId, form);
      if (!res.ok) setError(res.error ?? "Falha.");
      else {
        el.reset();
        setLinks([{ url: "", title: "" }]);
        setOpen(false);
        setMsg(res.message ?? "Criado.");
      }
    });
  }

  function send(deliverableId: string) {
    setError(null);
    setMsg(null);
    startTransition(async () => {
      const res = await sendDeliverableAction(taskId, deliverableId);
      if (!res.ok) setError(res.error ?? "Falha.");
      else setMsg(res.message ?? "Enviado.");
    });
  }

  return (
    <Card className="p-6">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-700">
          Entregáveis do cliente ({deliverables.length})
        </h2>
        {canCreate && hasClient && !open && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            Novo entregável
          </Button>
        )}
      </div>
      <p className="mb-3 text-xs text-ink-400">
        O que vai para aprovação do cliente. Ele vê só título, descrição e os
        links — nunca o processo interno.
      </p>

      {!hasClient && (
        <p className="rounded-lg bg-ink-50 px-3 py-2 text-sm text-ink-500">
          Esta tarefa não tem cliente. Defina um cliente para criar entregáveis.
        </p>
      )}

      {deliverables.length > 0 && (
        <ul className="mb-3 space-y-2">
          {deliverables.map((d) => {
            const meta = DELIV_STATUS_META[d.status] ?? DELIV_STATUS_META.rascunho;
            const sendable = d.status === "rascunho" || d.status === "reprovado";
            return (
              <li key={d.id} className="rounded-lg border border-ink-100 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-ink-800">
                    {d.title}
                  </span>
                  <Badge color={meta.color}>{meta.label}</Badge>
                </div>
                {d.description && (
                  <p className="mt-1 text-sm text-ink-600">{d.description}</p>
                )}
                {d.links.length > 0 && (
                  <ul className="mt-1 space-y-0.5">
                    {d.links.map((l, i) => (
                      <li key={i}>
                        <a
                          href={l.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-brand-600 hover:underline"
                        >
                          {l.title || l.url}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {canSend && sendable && (
                  <Button
                    size="sm"
                    className="mt-2"
                    onClick={() => send(d.id)}
                    disabled={pending}
                  >
                    Enviar para aprovação
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {open && canCreate && hasClient && (
        <form onSubmit={create} className="space-y-2 border-t border-ink-100 pt-3">
          <Input name="title" placeholder="Título para o cliente" required />
          <textarea
            name="description"
            placeholder="Descrição (o que é, o que muda)"
            className="min-h-16 w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
          />
          {links.map((l, i) => (
            <div key={i} className="flex gap-2">
              <Input
                value={l.url}
                onChange={(e) => {
                  const next = [...links];
                  next[i].url = e.target.value;
                  setLinks(next);
                }}
                placeholder="Link do Google Drive"
              />
              <Input
                value={l.title}
                onChange={(e) => {
                  const next = [...links];
                  next[i].title = e.target.value;
                  setLinks(next);
                }}
                placeholder="Rótulo"
                className="w-32"
              />
            </div>
          ))}
          <button
            type="button"
            onClick={() => setLinks([...links, { url: "", title: "" }])}
            className="text-xs text-brand-600 hover:underline"
          >
            + outro link
          </button>
          <div className="flex gap-2 pt-1">
            <Button type="submit" size="sm" disabled={pending}>
              Criar rascunho
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      {msg && <p className="mt-2 text-sm text-success">{msg}</p>}
    </Card>
  );
}

function SosPanel({
  taskId,
  sos,
  canRaise,
}: {
  taskId: string;
  sos: SosRow[];
  canRaise: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!theme.trim()) return;
    setError(null);
    startTransition(async () => {
      const res = await raiseSosAction(taskId, theme, description);
      if (!res.ok) setError(res.error ?? "Falha.");
      else {
        setTheme("");
        setDescription("");
        setOpen(false);
      }
    });
  }

  return (
    <Card className="p-6">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-700">
          SOS ao Head ({sos.length})
        </h2>
        {canRaise && !open && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            Pedir ajuda
          </Button>
        )}
      </div>
      <p className="mb-3 text-xs text-ink-400">
        Travou? Acione o Head da área. Fica registrado para treinamento.
      </p>

      {sos.length > 0 && (
        <ul className="mb-3 space-y-2">
          {sos.map((s) => (
            <li
              key={s.id}
              className="rounded-lg border border-ink-100 p-3 text-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-ink-800">{s.theme}</span>
                <Badge color={s.status === "aberto" ? "amber" : "green"}>
                  {s.status === "aberto" ? "Aberto" : "Resolvido"}
                </Badge>
              </div>
              {s.description && (
                <p className="mt-1 text-ink-600">{s.description}</p>
              )}
              <p className="mt-1 text-xs text-ink-400">
                {s.requesterName ?? "Alguém"}
                {s.status === "resolvido" && s.resolverName
                  ? ` · resolvido por ${s.resolverName}`
                  : ""}
              </p>
              {s.resolution && (
                <p className="mt-1 rounded bg-success-bg px-2 py-1 text-xs text-success">
                  {s.resolution}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {open && canRaise && (
        <form onSubmit={submit} className="space-y-2">
          <Input
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            placeholder="Tema (ex: configuração de campanha)"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descreva o que travou"
            className="min-h-20 w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
          />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={pending || !theme.trim()}>
              Enviar SOS
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </Card>
  );
}

function DangerZone({ taskId }: { taskId: string }) {
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);

  return (
    <Card className="border-danger/20 p-6">
      <h2 className="mb-3 text-sm font-semibold text-ink-700">Excluir</h2>
      {confirming ? (
        <div className="space-y-2">
          <p className="text-sm text-ink-600">
            Isto remove a tarefa e suas subtarefas. Confirmar?
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="danger"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  await deleteTaskAction(taskId);
                })
              }
            >
              Sim, excluir
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => setConfirming(true)}>
          Excluir tarefa
        </Button>
      )}
    </Card>
  );
}
