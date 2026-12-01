"use client";

import { useState, useTransition } from "react";
import { Badge, Button, Card, Input, Label } from "@/components/ui";
import { fmtRelative } from "@/lib/format";
import { PROVIDER_KINDS, PROVIDER_LABEL } from "@/lib/agents/meta";
import type { ProviderDTO } from "@/lib/agents/provider-service";
import { createProviderAction, deleteProviderAction, testProviderAction } from "./actions";

type Msg = { ok: boolean; text: string } | null;

export function ProvidersClient({ providers }: { providers: ProviderDTO[] }) {
  const [pending, startTransition] = useTransition();
  const [formMsg, setFormMsg] = useState<Msg>(null);
  const [rowMsg, setRowMsg] = useState<Record<string, Msg>>({});

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setFormMsg(null);
    startTransition(async () => {
      const res = await createProviderAction({
        provider: String(data.get("provider") ?? ""),
        label: String(data.get("label") ?? ""),
        apiKey: String(data.get("apiKey") ?? ""),
      });
      setFormMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) form.reset();
    });
  }

  function rowAction(id: string, action: () => Promise<{ ok: boolean; error?: string; message?: string }>) {
    setRowMsg((m) => ({ ...m, [id]: null }));
    startTransition(async () => {
      const res = await action();
      setRowMsg((m) => ({ ...m, [id]: { ok: res.ok, text: res.error ?? res.message ?? "" } }));
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <Card className="p-5">
        <h2 className="font-semibold text-ink-900">Minhas chaves</h2>
        <p className="mt-1 text-sm text-ink-500">
          Os agentes usam estas chaves para chamar o provedor de IA. O custo vai para a conta
          dona da chave.
        </p>
        {providers.length === 0 ? (
          <p className="mt-6 text-sm text-ink-500">Nenhuma chave cadastrada ainda.</p>
        ) : (
          <ul className="mt-4 divide-y divide-ink-100">
            {providers.map((p) => (
              <li key={p.id} className="py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink-900">{p.label}</p>
                    <p className="text-xs text-ink-500">
                      <Badge color="brand">{PROVIDER_LABEL[p.provider]}</Badge>{" "}
                      <span className="font-mono">{p.masked}</span> · {fmtRelative(p.updatedAt)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => rowAction(p.id, () => testProviderAction(p.id))}
                  >
                    Testar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => {
                      if (!confirm("Remover esta chave? Agentes que a usam deixam de funcionar.")) return;
                      rowAction(p.id, () => deleteProviderAction(p.id));
                    }}
                  >
                    Remover
                  </Button>
                </div>
                {rowMsg[p.id] && (
                  <p className={`mt-2 text-sm ${rowMsg[p.id]!.ok ? "text-success" : "text-danger"}`}>
                    {rowMsg[p.id]!.text}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="h-fit p-5">
        <h2 className="font-semibold text-ink-900">Adicionar chave</h2>
        <form onSubmit={submit} className="mt-4 space-y-4">
          <div>
            <Label htmlFor="provider">Provedor</Label>
            <select
              id="provider"
              name="provider"
              required
              className="h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm"
            >
              {PROVIDER_KINDS.map((k) => (
                <option key={k} value={k}>
                  {PROVIDER_LABEL[k]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="label">Nome (opcional)</Label>
            <Input id="label" name="label" maxLength={80} placeholder="Ex: Claude — conta Oxford" />
          </div>
          <div>
            <Label htmlFor="apiKey">Chave de API</Label>
            <Input id="apiKey" name="apiKey" type="password" required autoComplete="off" />
            <p className="mt-1 text-xs text-ink-500">
              A chave é testada antes de salvar e guardada cifrada. Depois só aparecem os 4
              últimos caracteres.
            </p>
          </div>
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Validando..." : "Validar e salvar"}
          </Button>
          {formMsg && (
            <p className={`text-sm ${formMsg.ok ? "text-success" : "text-danger"}`}>{formMsg.text}</p>
          )}
        </form>
      </Card>
    </div>
  );
}
