"use client";

import { useState, useTransition } from "react";
import { Button, Card } from "@/components/ui";
import { setClientTeamAction } from "../actions";

interface Person {
  id: string;
  name: string;
}

/**
 * Equipe do cliente: PM + Gestores de Tráfego elencados. Quem não é Head/
 * CEO/COO só enxerga os clientes em que está nesta lista.
 */
export function TeamPanel({
  clientId,
  pmName,
  members,
  candidates,
  canManage,
}: {
  clientId: string;
  pmName: string | null;
  members: Person[];
  candidates: Person[];
  canManage: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(members.map((m) => m.id)),
  );
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function save() {
    setMsg(null);
    startTransition(async () => {
      const res = await setClientTeamAction(clientId, [...selected]);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) setEditing(false);
    });
  }

  return (
    <Card className="p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">Equipe do cliente</h2>
        {canManage && (
          <Button size="sm" variant="secondary" onClick={() => setEditing((v) => !v)}>
            {editing ? "Cancelar" : "Gerenciar equipe"}
          </Button>
        )}
      </div>
      <p className="mt-1 text-xs text-ink-500">
        PM e Gestores de Tráfego só enxergam os clientes em que estão elencados.
        Head, CEO e COO veem todos.
      </p>

      <p className="mt-3 text-sm text-ink-700">
        <span className="text-ink-400">PM:</span> {pmName ?? "— sem PM —"}
      </p>

      {!editing ? (
        <p className="mt-1 text-sm text-ink-700">
          <span className="text-ink-400">Gestores de Tráfego:</span>{" "}
          {members.length > 0 ? members.map((m) => m.name).join(", ") : "— nenhum —"}
        </p>
      ) : (
        <div className="mt-3 space-y-2">
          {candidates.length === 0 && (
            <p className="text-sm text-ink-500">
              Nenhum usuário com o cargo Gestor de Tráfego.
            </p>
          )}
          {candidates.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm text-ink-800">
              <input
                type="checkbox"
                checked={selected.has(p.id)}
                onChange={() => toggle(p.id)}
              />
              {p.name}
            </label>
          ))}
          <Button size="sm" onClick={save} disabled={pending}>
            {pending ? "Salvando…" : "Salvar equipe"}
          </Button>
        </div>
      )}
      {msg?.text && (
        <p className={`mt-3 text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>
          {msg.text}
        </p>
      )}
    </Card>
  );
}
