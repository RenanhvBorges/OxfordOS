"use client";

import { useState, useTransition } from "react";
import { Button, Input, Label, Card, Badge } from "@/components/ui";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  inviteCollaboratorAction,
  regenerateInviteLinkAction,
  setUserActiveAction,
  updateUserRolesAction,
  deleteInvitationAction,
  deleteUserAction,
} from "./actions";

interface RoleOpt {
  id: string;
  key: string;
  name: string;
}
interface Collaborator {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  isActive: boolean;
  roleKeys: string[];
  /** Tarefas em aberto atribuídas a ele (ficam sem responsável ao excluir). */
  openTasks: number;
}
interface PendingInvite {
  id: string;
  name: string;
  email: string;
  expiresAt: string;
}

/** Copia para a área de transferência; devolve false se o navegador negar. */
async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function UsuariosClient({
  collaborators,
  pendingInvites,
  roles,
}: {
  collaborators: Collaborator[];
  pendingInvites: PendingInvite[];
  roles: RoleOpt[];
}) {
  return (
    <div className="space-y-8">
      <InviteForm roles={roles} />
      <PendingInvites invites={pendingInvites} />
      <CollaboratorList collaborators={collaborators} roles={roles} />
    </div>
  );
}

function Feedback({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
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

function InviteForm({ roles }: { roles: RoleOpt[] }) {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    selected.forEach((id) => form.append("roleIds", id));
    const el = e.currentTarget;
    startTransition(async () => {
      const res = await inviteCollaboratorAction(form);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      setLink(res.url ?? null);
      if (res.url) await copyToClipboard(res.url);
      if (res.ok) {
        el.reset();
        setSelected(new Set());
      }
    });
  }

  return (
    <Card className="p-6">
      <h2 className="mb-4 text-base font-semibold">Convidar colaborador</h2>
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="name">Nome</Label>
            <Input id="name" name="name" required placeholder="Nome completo" />
          </div>
          <div>
            <Label htmlFor="email">E-mail</Label>
            <Input
              id="email"
              name="email"
              type="email"
              required
              placeholder="colaborador@suaagencia.com"
            />
          </div>
        </div>
        <div>
          <Label>Cargos</Label>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {roles.map((r) => (
              <label
                key={r.id}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-ink-50"
              >
                <input
                  type="checkbox"
                  checked={selected.has(r.id)}
                  onChange={() => toggle(r.id)}
                  className="h-4 w-4 rounded border-ink-300"
                />
                <span>{r.name}</span>
              </label>
            ))}
          </div>
        </div>
        <Feedback msg={msg} />
        {link && <LinkBox url={link} />}
        <Button type="submit" disabled={pending}>
          {pending ? "Criando…" : "Criar convite"}
        </Button>
      </form>
    </Card>
  );
}

/** Mostra o link recém-gerado (caso a cópia automática seja bloqueada). */
function LinkBox({ url }: { url: string }) {
  return (
    <input
      readOnly
      value={url}
      onFocus={(e) => e.currentTarget.select()}
      aria-label="Link do convite"
      className="w-full rounded-md border border-ink-200 bg-ink-50 px-3 py-2 font-mono text-xs text-ink-700"
    />
  );
}

function PendingInvites({ invites }: { invites: PendingInvite[] }) {
  const [pending, startTransition] = useTransition();
  const [toDelete, setToDelete] = useState<PendingInvite | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [link, setLink] = useState<string | null>(null);

  function regenerate(id: string) {
    startTransition(async () => {
      const res = await regenerateInviteLinkAction(id);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      setLink(res.url ?? null);
      if (res.url) await copyToClipboard(res.url);
    });
  }

  function confirmDelete() {
    if (!toDelete) return;
    startTransition(async () => {
      const res = await deleteInvitationAction(toDelete.id);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      setLink(null);
      setToDelete(null);
    });
  }

  // Sem convites e sem mensagem a mostrar: não ocupa espaço. (O cartão fica
  // montado após excluir o último convite para exibir a confirmação.)
  if (invites.length === 0 && !msg) return null;

  return (
    <Card className="p-6">
      <h2 className="mb-1 text-base font-semibold">
        Convites pendentes ({invites.length})
      </h2>
      <p className="mb-4 text-xs text-ink-500">
        Por segurança, o link só aparece quando é gerado. Perdeu o link? Gere um
        novo — o anterior para de funcionar.
      </p>
      <ul className="divide-y divide-ink-100">
        {invites.map((inv) => (
          <li key={inv.id} className="flex items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{inv.name}</p>
              <p className="truncate text-xs text-ink-500">{inv.email}</p>
            </div>
            <div className="flex shrink-0 gap-1">
              <button
                onClick={() => regenerate(inv.id)}
                disabled={pending}
                className="rounded-md px-2 py-1 text-xs text-brand-600 hover:bg-brand-50 disabled:opacity-50"
                title="Gera e copia um novo link (o anterior para de funcionar)"
              >
                Gerar novo link
              </button>
              <button
                onClick={() => setToDelete(inv)}
                disabled={pending}
                className="rounded-md px-2 py-1 text-xs text-danger hover:bg-red-50"
                title="Cancelar este convite"
              >
                Excluir
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-2">
        <Feedback msg={msg} />
        {link && <LinkBox url={link} />}
      </div>
      <ConfirmDialog
        open={toDelete !== null}
        title="Excluir convite?"
        confirmLabel="Excluir convite"
        confirmVariant="danger"
        pending={pending}
        pendingLabel="Excluindo…"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      >
        <p>
          O link enviado para <strong>{toDelete?.email}</strong> deixa de
          funcionar. Você pode convidar a pessoa de novo depois.
        </p>
      </ConfirmDialog>
    </Card>
  );
}

function CollaboratorList({
  collaborators,
  roles,
}: {
  collaborators: Collaborator[];
  roles: RoleOpt[];
}) {
  return (
    <Card className="p-6">
      <h2 className="mb-4 text-base font-semibold">
        Colaboradores ({collaborators.length})
      </h2>
      {collaborators.length === 0 ? (
        <p className="text-sm text-ink-500">
          Nenhum colaborador ativou o acesso ainda.
        </p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {collaborators.map((c) => (
            <CollaboratorRow key={c.id} collaborator={c} roles={roles} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function CollaboratorRow({
  collaborator,
  roles,
}: {
  collaborator: Collaborator;
  roles: RoleOpt[];
}) {
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(
    () =>
      new Set(
        roles.filter((r) => collaborator.roleKeys.includes(r.key)).map((r) => r.id),
      ),
  );

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function saveRoles() {
    startTransition(async () => {
      const res = await updateUserRolesAction(collaborator.id, [...selected]);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) setEditing(false);
    });
  }

  const [confirmDelete, setConfirmDelete] = useState(false);

  function doDelete() {
    startTransition(async () => {
      const res = await deleteUserAction(collaborator.id);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      setConfirmDelete(false);
    });
  }

  function toggleActive() {
    startTransition(async () => {
      const res = await setUserActiveAction(
        collaborator.id,
        !collaborator.isActive,
      );
      if (!res.ok) setMsg({ ok: false, text: res.error ?? "" });
    });
  }

  return (
    <li className="py-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-medium">{collaborator.name}</p>
            {collaborator.isAdmin && <Badge color="brand">Admin</Badge>}
            {!collaborator.isActive && <Badge color="red">Inativo</Badge>}
          </div>
          <p className="truncate text-xs text-ink-500">{collaborator.email}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {collaborator.roleKeys.length === 0 ? (
              <span className="text-xs text-ink-400">Sem cargos</span>
            ) : (
              collaborator.roleKeys.map((k) => (
                <Badge key={k} color="slate">
                  {k}
                </Badge>
              ))
            )}
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? "Cancelar" : "Cargos"}
          </Button>
          <Button
            size="sm"
            variant={collaborator.isActive ? "ghost" : "secondary"}
            onClick={toggleActive}
            disabled={pending}
          >
            {collaborator.isActive ? "Desativar" : "Reativar"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setConfirmDelete(true)}
            disabled={pending}
          >
            Excluir
          </Button>
        </div>
      </div>
      {!editing && msg && !msg.ok && <Feedback msg={msg} />}

      <ConfirmDialog
        open={confirmDelete}
        title={`Excluir ${collaborator.name}?`}
        confirmLabel="Excluir colaborador"
        confirmVariant="danger"
        pending={pending}
        pendingLabel="Excluindo…"
        onConfirm={doDelete}
        onCancel={() => setConfirmDelete(false)}
      >
        <p>
          A conta, o acesso e os cargos são apagados de forma definitiva. Para
          só bloquear o acesso mantendo o histórico, use{" "}
          <strong>Desativar</strong>.
        </p>
        {collaborator.openTasks > 0 && (
          <p className="font-medium text-danger">
            {collaborator.openTasks} tarefa(s) em aberto ficarão sem
            responsável.
          </p>
        )}
      </ConfirmDialog>

      {editing && (
        <div className="mt-3 rounded-lg border border-ink-200 p-3">
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {roles.map((r) => (
              <label
                key={r.id}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-ink-50"
              >
                <input
                  type="checkbox"
                  checked={selected.has(r.id)}
                  onChange={() => toggle(r.id)}
                  className="h-4 w-4 rounded border-ink-300"
                />
                <span>{r.name}</span>
              </label>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-3">
            <Button size="sm" onClick={saveRoles} disabled={pending}>
              {pending ? "Salvando…" : "Salvar cargos"}
            </Button>
            <Feedback msg={msg} />
          </div>
        </div>
      )}
    </li>
  );
}
