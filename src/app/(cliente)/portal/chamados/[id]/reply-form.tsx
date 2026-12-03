"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { replyTicketAction } from "../actions";

export function ReplyForm({ ticketId }: { ticketId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const el = e.currentTarget;
    const form = new FormData(el);
    startTransition(async () => {
      const res = await replyTicketAction(ticketId, form);
      if (!res.ok) {
        setError(res.error ?? "Não foi possível enviar.");
        return;
      }
      el.reset();
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <textarea
        name="body"
        required
        rows={4}
        maxLength={5000}
        placeholder="Escreva sua mensagem…"
        className="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
      />
      {error && <p className="text-sm text-danger">{error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Enviando…" : "Enviar mensagem"}
      </Button>
    </form>
  );
}
