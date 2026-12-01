"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { MAX_TEST_MESSAGE } from "@/lib/agents/meta";
import type { TestMessageDTO } from "@/lib/agents/run-service";
import { clearTestAction, sendTestMessageAction } from "./actions";

export function TestChat({
  agentId,
  agentName,
  messages,
}: {
  agentId: string;
  agentName: string;
  messages: TestMessageDTO[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, sent]);

  function send(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || pending) return;
    setError(null);
    setSent(text);
    setDraft("");
    startTransition(async () => {
      const res = await sendTestMessageAction(agentId, text);
      if (!res.ok) setError(res.error ?? "Falha ao executar o agente.");
      setSent(null);
      router.refresh();
    });
  }

  function clear() {
    if (!confirm("Limpar a conversa de teste? O log de execuções é mantido.")) return;
    startTransition(async () => {
      await clearTestAction(agentId);
      router.refresh();
    });
  }

  return (
    <Card className="flex h-[70vh] flex-col">
      <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3">
        <p className="text-sm text-ink-500">
          Conversa de teste com <strong className="text-ink-800">{agentName}</strong>. Sem
          ferramentas nem dados das plataformas.
        </p>
        <Button size="sm" variant="ghost" onClick={clear} disabled={pending || messages.length === 0}>
          Limpar conversa
        </Button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {messages.length === 0 && !sent && (
          <p className="text-center text-sm text-ink-400">Mande uma mensagem para testar o agente.</p>
        )}
        {messages.map((m) => (
          <Bubble key={m.id} mine={m.author === "usuario"} text={m.body} />
        ))}
        {sent && <Bubble mine text={sent} />}
        {pending && sent && <p className="text-sm text-ink-400">{agentName} está pensando…</p>}
        <div ref={endRef} />
      </div>

      {error && <p className="px-4 pb-2 text-sm text-danger">{error}</p>}
      <form onSubmit={send} className="flex gap-2 border-t border-ink-100 p-3">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) send(e);
          }}
          rows={2}
          maxLength={MAX_TEST_MESSAGE}
          placeholder="Escreva e tecle Enter (Shift+Enter quebra a linha)"
          className="flex-1 resize-none rounded-lg border border-ink-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
        />
        <Button type="submit" disabled={pending || !draft.trim()}>
          Enviar
        </Button>
      </form>
    </Card>
  );
}

function Bubble({ mine, text }: { mine: boolean; text: string }) {
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[80%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm ${
          mine ? "bg-brand-500 text-white" : "bg-ink-100 text-ink-900"
        }`}
      >
        {text}
      </div>
    </div>
  );
}
