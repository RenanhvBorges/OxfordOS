"use client";

import { useState, useTransition } from "react";
import { Button, Input, Card, Badge } from "@/components/ui";
import { fmtRelative } from "@/lib/format";
import {
  saveIntegrationAction,
  syncIntegrationAction,
  removeIntegrationAction,
} from "./integration-actions";

interface Integration {
  id: string;
  platform: string;
  externalAccountId: string;
  status: string;
  hasCredential: boolean;
  lastError: string | null;
  lastSyncedAt: string | null;
}

const PLATFORMS = [
  { key: "meta_ads", label: "Meta Ads", hint: "ID da conta (act_...)" },
  { key: "google_ads", label: "Google Ads", hint: "Customer ID (só dígitos)" },
];

const STATUS_META: Record<string, { label: string; color: "green" | "amber" | "red" }> = {
  ativa: { label: "Ativa", color: "green" },
  pausada: { label: "Pausada", color: "amber" },
  erro: { label: "Erro", color: "red" },
};

export function IntegrationsPanel({
  clientId,
  integrations,
  canManage,
}: {
  clientId: string;
  integrations: Integration[];
  canManage: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMsg(null);
    const form = new FormData(e.currentTarget);
    const el = e.currentTarget;
    startTransition(async () => {
      const res = await saveIntegrationAction(clientId, form);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) {
        el.reset();
        setOpen(false);
      }
    });
  }

  function sync(id: string) {
    setMsg(null);
    startTransition(async () => {
      const res = await syncIntegrationAction(id, clientId);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
    });
  }

  function remove(id: string) {
    startTransition(async () => {
      await removeIntegrationAction(id, clientId);
    });
  }

  return (
    <Card className="p-6">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-700">
          Integrações de anúncios ({integrations.length})
        </h2>
        {canManage && !open && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            Conectar plataforma
          </Button>
        )}
      </div>
      <p className="mb-3 text-xs text-ink-400">
        Somente leitura: o app lê as métricas, nunca altera as campanhas. As
        credenciais ficam cifradas.
      </p>

      {integrations.length > 0 && (
        <ul className="mb-3 divide-y divide-ink-100">
          {integrations.map((i) => {
            const plat = PLATFORMS.find((p) => p.key === i.platform);
            const st = STATUS_META[i.status] ?? STATUS_META.ativa;
            return (
              <li key={i.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-ink-800">
                      {plat?.label ?? i.platform}
                    </span>
                    <Badge color={st.color}>{st.label}</Badge>
                    {!i.hasCredential && (
                      <Badge color="amber">sem token</Badge>
                    )}
                  </div>
                  <p className="truncate text-xs text-ink-500">
                    {i.externalAccountId}
                    {i.lastSyncedAt
                      ? ` · sync ${fmtRelative(i.lastSyncedAt)}`
                      : " · nunca sincronizado"}
                  </p>
                  {i.lastError && (
                    <p className="truncate text-xs text-danger">{i.lastError}</p>
                  )}
                </div>
                {canManage && (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => sync(i.id)}
                      disabled={pending}
                    >
                      Sincronizar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => remove(i.id)}
                      disabled={pending}
                    >
                      Remover
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {open && canManage && (
        <form onSubmit={save} className="space-y-2 border-t border-ink-100 pt-3">
          <select
            name="platform"
            className="h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
          >
            {PLATFORMS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
          <Input
            name="externalAccountId"
            placeholder="ID da conta de anúncios"
            required
          />
          <Input
            name="credential"
            type="password"
            placeholder="Token de acesso (deixe em branco p/ manter)"
          />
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
        <p className={`mt-2 text-sm ${msg.ok ? "text-success" : "text-danger"}`}>
          {msg.text}
        </p>
      )}
    </Card>
  );
}
