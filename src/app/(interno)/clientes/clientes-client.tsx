"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Button, Input, Label, Card, Badge } from "@/components/ui";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  createClientAction,
  updateClientAction,
  setClientActiveAction,
  getClientDeletionSummaryAction,
  deleteClientAction,
} from "./actions";
import type { ClientDeletionSummary } from "@/lib/client-service";

interface PM {
  id: string;
  name: string;
  email: string;
}
interface Client {
  id: string;
  name: string;
  company: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  isActive: boolean;
  pmId: string | null;
  pmName: string | null;
}

export function ClientesClient({
  clients,
  pms,
  canCreate,
  canEdit,
  canDelete,
}: {
  clients: Client[];
  pms: PM[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const [creating, setCreating] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <p className="eyebrow text-xs text-ink-400">Carteira</p>
          <h1 className="mt-1 font-display text-4xl text-ink-950">Clientes</h1>
          <p className="mt-1 text-sm text-ink-500">
            Cada cliente corresponde a um projeto único da agência.
          </p>
        </div>
        {canCreate && (
          <Button onClick={() => setCreating((v) => !v)}>
            {creating ? "Fechar" : "Novo cliente"}
          </Button>
        )}
      </div>

      {creating && canCreate && (
        <ClientForm pms={pms} onDone={() => setCreating(false)} />
      )}

      <Card className="p-6">
        <h2 className="mb-4 text-base font-semibold">
          Carteira ({clients.length})
        </h2>
        {clients.length === 0 ? (
          <p className="text-sm text-ink-500">
            Nenhum cliente cadastrado ainda.
          </p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {clients.map((c) => (
              <ClientRow
                key={c.id}
                client={c}
                pms={pms}
                canEdit={canEdit}
                canDelete={canDelete}
              />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Feedback({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg || !msg.text) return null;
  return (
    <p
      className={`rounded-lg px-3 py-2 text-sm ${
        msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"
      }`}
    >
      {msg.text}
    </p>
  );
}

function ClientFields({
  defaults,
  pms,
}: {
  defaults?: Partial<Client>;
  pms: PM[];
}) {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="name">Nome do cliente *</Label>
          <Input id="name" name="name" required defaultValue={defaults?.name ?? ""} />
        </div>
        <div>
          <Label htmlFor="company">Empresa</Label>
          <Input
            id="company"
            name="company"
            defaultValue={defaults?.company ?? ""}
          />
        </div>
        <div>
          <Label htmlFor="contactName">Contato</Label>
          <Input
            id="contactName"
            name="contactName"
            defaultValue={defaults?.contactName ?? ""}
          />
        </div>
        <div>
          <Label htmlFor="contactEmail">E-mail do contato</Label>
          <Input
            id="contactEmail"
            name="contactEmail"
            type="email"
            defaultValue={defaults?.contactEmail ?? ""}
          />
        </div>
        <div>
          <Label htmlFor="contactPhone">Telefone</Label>
          <Input
            id="contactPhone"
            name="contactPhone"
            defaultValue={defaults?.contactPhone ?? ""}
          />
        </div>
        <div>
          <Label htmlFor="pmId">PM responsável</Label>
          <select
            id="pmId"
            name="pmId"
            defaultValue={defaults?.pmId ?? ""}
            className="h-10 w-full rounded-lg border border-ink-300 bg-white px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          >
            <option value="">— Sem PM —</option>
            {pms.map((pm) => (
              <option key={pm.id} value={pm.id}>
                {pm.name}
              </option>
            ))}
          </select>
        </div>
      </div>
    </>
  );
}

function ClientForm({ pms, onDone }: { pms: PM[]; onDone: () => void }) {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await createClientAction(form);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) onDone();
    });
  }

  return (
    <Card className="p-6">
      <h2 className="mb-4 text-base font-semibold">Novo cliente</h2>
      <form onSubmit={onSubmit} className="space-y-4">
        <ClientFields pms={pms} />
        <Feedback msg={msg} />
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Cadastrar cliente"}
        </Button>
      </form>
    </Card>
  );
}

function ClientRow({
  client,
  pms,
  canEdit,
  canDelete,
}: {
  client: Client;
  pms: PM[];
  canEdit: boolean;
  canDelete: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [summary, setSummary] = useState<ClientDeletionSummary | null>(null);
  const [typedName, setTypedName] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await updateClientAction(client.id, form);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) setEditing(false);
    });
  }

  function openDelete() {
    setDeleting(true);
    setSummary(null);
    setTypedName("");
    setDeleteError(null);
    getClientDeletionSummaryAction(client.id).then((res) => {
      if (res.ok && res.summary) setSummary(res.summary);
      else setDeleteError(res.error ?? "Não foi possível carregar o resumo.");
    });
  }

  function confirmDelete() {
    setDeleteError(null);
    startTransition(async () => {
      const res = await deleteClientAction(client.id, typedName);
      if (!res.ok) setDeleteError(res.error ?? "Falha ao excluir.");
      else setDeleting(false);
    });
  }

  const blocked = (summary?.decisions ?? 0) > 0;
  const nameMatches =
    typedName.trim().toLowerCase() === client.name.trim().toLowerCase();

  function toggleActive() {
    startTransition(async () => {
      await setClientActiveAction(client.id, !client.isActive);
    });
  }

  return (
    <li className="py-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Link
              href={`/clientes/${client.id}`}
              className="truncate text-sm font-medium text-ink-900 hover:text-brand-600 hover:underline"
            >
              {client.name}
            </Link>
            {client.company && (
              <span className="truncate text-xs text-ink-400">
                {client.company}
              </span>
            )}
            {!client.isActive && <Badge color="red">Inativo</Badge>}
          </div>
          <p className="text-xs text-ink-500">
            PM: {client.pmName ?? "— sem PM —"}
            {client.contactEmail ? ` · ${client.contactEmail}` : ""}
          </p>
        </div>
        {canEdit && (
          <div className="flex shrink-0 gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setEditing((v) => !v)}
            >
              {editing ? "Cancelar" : "Editar"}
            </Button>
            <Button
              size="sm"
              variant={client.isActive ? "ghost" : "secondary"}
              onClick={toggleActive}
              disabled={pending}
            >
              {client.isActive ? "Desativar" : "Reativar"}
            </Button>
            {canDelete && (
              <Button
                size="sm"
                variant="ghost"
                className="text-danger hover:bg-danger-bg hover:text-danger"
                onClick={openDelete}
                disabled={pending}
              >
                Excluir
              </Button>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={deleting}
        title={`Excluir ${client.name}?`}
        confirmLabel="Excluir definitivamente"
        confirmVariant="danger"
        pending={pending}
        pendingLabel="Excluindo…"
        confirmDisabled={!summary || !nameMatches}
        hideConfirm={blocked}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(false)}
      >
        {!summary && !deleteError && <p>Verificando o que está ligado a este cliente…</p>}
        {summary && blocked && (
          <p className="rounded-lg bg-warning-bg px-3 py-2 text-warning">
            Este cliente tem {summary.decisions} decisão(ões) de aprovação
            registrada(s). Esse histórico é imutável (auditoria), então o cliente
            não pode ser excluído — use <strong>Desativar</strong>.
          </p>
        )}
        {summary && !blocked && (
          <>
            <p>
              Isto apaga <strong>para sempre</strong>, junto com o cliente:
            </p>
            <ul className="list-disc space-y-0.5 pl-5">
              <li>{summary.tasks} tarefa(s) e subtarefa(s)</li>
              <li>{summary.deliverables} entregável(is) em rascunho/pendente(s)</li>
              <li>{summary.contacts} contato(s) do portal</li>
              <li>{summary.integrations} integração(ões) de anúncios e suas métricas</li>
            </ul>
            <p>Para apenas pausar o cliente, use “Desativar”.</p>
            <label htmlFor={`del-${client.id}`} className="block font-medium text-ink-700">
              Digite <strong>{client.name}</strong> para confirmar
            </label>
            <Input
              id={`del-${client.id}`}
              value={typedName}
              onChange={(e) => setTypedName(e.target.value)}
              autoComplete="off"
              autoFocus
            />
          </>
        )}
        {deleteError && <p className="text-danger">{deleteError}</p>}
      </ConfirmDialog>

      {editing && canEdit && (
        <form
          onSubmit={onSubmit}
          className="mt-3 space-y-4 rounded-lg border border-ink-200 p-4"
        >
          <ClientFields defaults={client} pms={pms} />
          <Feedback msg={msg} />
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? "Salvando…" : "Salvar alterações"}
          </Button>
        </form>
      )}
    </li>
  );
}
