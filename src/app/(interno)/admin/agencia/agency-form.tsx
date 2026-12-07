"use client";

import { useState, useTransition } from "react";
import { Button, Input, Label, Card } from "@/components/ui";
import { updateAgencyAction } from "./actions";

export function AgencyForm({ name }: { name: string }) {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await updateAgencyAction(form);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
    });
  }

  return (
    <Card className="p-6">
      <h2 className="mb-1 text-base font-semibold">Dados da agência</h2>
      <p className="mb-4 text-sm text-ink-500">
        O nome aparece para a equipe e para os clientes no portal (ex: “peça um
        novo link ao seu contato na …”).
      </p>
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <Label htmlFor="name">Nome da agência</Label>
          <Input id="name" name="name" required maxLength={120} defaultValue={name} />
        </div>
        {msg && (
          <p
            className={`rounded-lg px-3 py-2 text-sm ${
              msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"
            }`}
          >
            {msg.text}
          </p>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar"}
        </Button>
      </form>
    </Card>
  );
}
