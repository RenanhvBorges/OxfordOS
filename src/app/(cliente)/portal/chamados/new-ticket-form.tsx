"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Card, Input, Label } from "@/components/ui";
import { TICKET_CATEGORY } from "@/db/schema";
import { CATEGORY_LABEL } from "@/lib/ticket-meta";
import { openTicketAction } from "./actions";

const fieldCls =
  "w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

export function NewTicketForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await openTicketAction(form);
      if (!res.ok) {
        setError(res.error ?? "Não foi possível abrir o chamado.");
        return;
      }
      router.push(`/portal/chamados/${res.id}`);
    });
  }

  if (!open) {
    return <Button onClick={() => setOpen(true)}>Abrir chamado</Button>;
  }

  return (
    <Card className="p-6">
      <h2 className="mb-1 text-base font-semibold text-ink-900">Novo chamado</h2>
      <p className="mb-4 text-xs text-ink-500">
        Descreva o que você precisa. Seu gerente de projetos responde em até 24
        horas úteis (segunda a sexta, das 9h às 18h).
      </p>
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Label htmlFor="subject">Assunto *</Label>
            <Input id="subject" name="subject" required maxLength={140} placeholder="Ex.: Pausar a campanha de remarketing" />
          </div>
          <div>
            <Label htmlFor="category">Tipo</Label>
            <select id="category" name="category" defaultValue="outro" className={fieldCls}>
              {TICKET_CATEGORY.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <Label htmlFor="body">O que você precisa? *</Label>
          <textarea
            id="body"
            name="body"
            required
            rows={5}
            maxLength={5000}
            className={fieldCls}
            placeholder="Conte os detalhes. Se tiver links (Drive, imagens, etc.), cole aqui."
          />
        </div>
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Enviando…" : "Enviar chamado"}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}
