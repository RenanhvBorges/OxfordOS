"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { replyToTicketAction } from "../actions";

export function TeamReplyForm({ ticketId }: { ticketId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function send(form: HTMLFormElement, close: boolean) {
    setError(null);
    const data = new FormData(form);
    if (close) data.set("close", "1");
    startTransition(async () => {
      const res = await replyToTicketAction(ticketId, data);
      if (!res.ok) {
        setError(res.error ?? "Não foi possível enviar.");
        return;
      }
      form.reset();
      router.refresh();
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send(e.currentTarget, false);
      }}
      className="space-y-3"
    >
      <textarea
        name="body"
        rows={5}
        maxLength={5000}
        placeholder="Escreva a resposta para o cliente…"
        className="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
      />
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Enviando…" : "Responder"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={(e) => send(e.currentTarget.form!, true)}
          title="Envia a resposta (se houver) e encerra o chamado"
        >
          Responder e encerrar
        </Button>
      </div>
    </form>
  );
}
