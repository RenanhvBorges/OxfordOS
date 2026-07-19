"use client";

import { useState, useTransition } from "react";
import { Button, Input, Label, Card } from "@/components/ui";
import { requestAccessAction } from "../actions";

export default function PortalLoginPage() {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMsg(null);
    setError(null);
    const form = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await requestAccessAction(form);
      if (!res.ok) setError(res.error ?? "Falha.");
      else setMsg(res.message ?? "Enviado.");
    });
  }

  return (
    <div className="mx-auto max-w-sm py-8">
      <h1 className="mb-1 font-display text-3xl text-ink-950">
        Portal do cliente
      </h1>
      <p className="mb-6 text-sm text-ink-500">
        Acompanhe e aprove suas entregas. Enviamos um link de acesso ao seu
        e-mail — sem senha.
      </p>
      <Card className="p-6">
        {msg ? (
          <p className="rounded-lg bg-success-bg px-3 py-3 text-sm text-success">
            {msg}
          </p>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            <div>
              <Label htmlFor="email">Seu e-mail</Label>
              <Input
                id="email"
                name="email"
                type="email"
                required
                placeholder="voce@empresa.com"
              />
            </div>
            {error && (
              <p className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? "Enviando…" : "Receber link de acesso"}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
