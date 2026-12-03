"use client";

import { useState, useTransition } from "react";
import { Button, Input, Card } from "@/components/ui";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  addClientContactAction,
  generatePortalAccessLinkAction,
  revokeClientContactAccessAction,
  setClientContactActiveAction,
  deleteClientContactAction,
} from "../actions";

interface Contact {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
}

export function PortalContacts({
  clientId,
  contacts,
  canManage,
}: {
  clientId: string;
  contacts: Contact[];
  canManage: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [toDelete, setToDelete] = useState<Contact | null>(null);

  function run(fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) {
    setMsg(null);
    startTransition(async () => {
      const res = await fn();
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      setToDelete(null);
    });
  }

  function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMsg(null);
    const form = new FormData(e.currentTarget);
    const el = e.currentTarget;
    startTransition(async () => {
      const res = await addClientContactAction(clientId, form);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) {
        el.reset();
        setOpen(false);
      }
    });
  }

  function copyAccessLink(contactId: string) {
    setMsg(null);
    startTransition(async () => {
      const res = await generatePortalAccessLinkAction(contactId, clientId);
      if (res.ok && res.url) {
        await navigator.clipboard.writeText(res.url);
      }
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
    });
  }

  return (
    <Card className="p-6">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-700">
          Contatos do portal ({contacts.length})
        </h2>
        {canManage && !open && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            Adicionar contato
          </Button>
        )}
      </div>
      <p className="mb-3 text-xs text-ink-400">
        Quem acessa o portal. Login sem senha: o link de acesso é permanente
        (não expira) — copie e compartilhe manualmente (WhatsApp etc.); o app
        não envia nada. Se o link vazar, use Revogar acesso e gere outro.
      </p>

      {contacts.length > 0 && (
        <ul className="mb-3 divide-y divide-ink-100">
          {contacts.map((c) => (
            <li key={c.id} className="flex items-center justify-between py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-ink-800">
                  {c.name}
                  {!c.isActive && (
                    <span className="ml-2 text-xs font-normal text-danger">inativo</span>
                  )}
                </p>
                <p className="truncate text-xs text-ink-500">{c.email}</p>
              </div>
              {canManage && (
                <div className="flex shrink-0 flex-wrap justify-end gap-1">
                  {c.isActive && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => copyAccessLink(c.id)}
                      disabled={pending}
                      title="Copia o link de acesso permanente do contato"
                    >
                      Copiar link de acesso
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => run(() => revokeClientContactAccessAction(c.id, clientId))}
                    disabled={pending}
                    title="Invalida o link atual e encerra as sessões abertas"
                  >
                    Revogar acesso
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      run(() => setClientContactActiveAction(c.id, clientId, !c.isActive))
                    }
                    disabled={pending}
                  >
                    {c.isActive ? "Desativar" : "Reativar"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setToDelete(c)}
                    disabled={pending}
                  >
                    Excluir
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {open && canManage && (
        <form onSubmit={add} className="space-y-2 border-t border-ink-100 pt-3">
          <div className="grid grid-cols-2 gap-2">
            <Input name="name" placeholder="Nome" required />
            <Input name="email" type="email" placeholder="E-mail" required />
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={pending}>
              Salvar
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
      {msg && (
        <p
          className={`mt-2 text-sm ${msg.ok ? "text-success" : "text-danger"}`}
        >
          {msg.text}
        </p>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        title={`Excluir ${toDelete?.name ?? "contato"}?`}
        confirmLabel="Excluir contato"
        confirmVariant="danger"
        pending={pending}
        pendingLabel="Excluindo…"
        onConfirm={() => toDelete && run(() => deleteClientContactAction(toDelete.id, clientId))}
        onCancel={() => setToDelete(null)}
      >
        <p>
          O contato e os links de acesso dele ao portal são apagados. Se ele já
          aprovou ou reprovou entregas, o histórico é imutável e a exclusão é
          recusada — nesse caso, use <strong>Desativar</strong>.
        </p>
      </ConfirmDialog>
    </Card>
  );
}
