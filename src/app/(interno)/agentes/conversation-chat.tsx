"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AgentAvatar } from "@/components/agent-avatar";
import { Markdown } from "@/components/markdown";
import { Button, Card } from "@/components/ui";
import { colorByKey } from "@/lib/agents/appearance";
import { MAX_TEST_MESSAGE } from "@/lib/agents/meta";
import type { ConvoMessageDTO } from "@/lib/agents/conversation-service";

type ActionResult = { ok: boolean; error?: string };

/**
 * Conversa 1 a 1 com um agente (aba Testar e chat privado do PM). O que muda entre
 * as duas são as Server Actions recebidas e os textos.
 */
export function ConversationChat({
  agentId,
  agentName,
  seed,
  color,
  messages,
  send: sendAction,
  clear: clearAction,
  intro,
  emptyText = "Mande uma mensagem para o agente.",
  heightClass = "h-[70vh]",
}: {
  agentId: string;
  agentName: string;
  seed: string;
  color: string;
  messages: ConvoMessageDTO[];
  send: (agentId: string, text: string) => Promise<ActionResult>;
  clear: (agentId: string) => Promise<ActionResult>;
  intro: string;
  emptyText?: string;
  heightClass?: string;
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
      const res = await sendAction(agentId, text);
      if (!res.ok) setError(res.error ?? "Falha ao executar o agente.");
      setSent(null);
      router.refresh();
    });
  }

  function clear() {
    if (!confirm("Limpar a conversa de teste? O log de execuções é mantido.")) return;
    startTransition(async () => {
      await clearAction(agentId);
      router.refresh();
    });
  }

  return (
    <Card className={`relative flex ${heightClass} flex-col overflow-hidden`}>
      <div className="h-1.5 shrink-0" style={{ background: colorByKey(color).main }} aria-hidden="true" />
      <div className="flex items-center justify-between gap-3 border-b border-ink-100 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <AgentAvatar seed={seed} color={color} size={32} name={agentName} />
          <p className="truncate text-sm text-ink-500">
            <strong className="text-ink-800">{agentName}</strong> · {intro}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={clear} disabled={pending || messages.length === 0}>
          Limpar conversa
        </Button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && !sent && (
          <p className="text-center text-sm text-ink-400">{emptyText}</p>
        )}
        {messages.map((m) =>
          m.author === "usuario" ? (
            <UserBubble key={m.id} text={m.body} />
          ) : (
            <AgentBubble key={m.id} m={m} seed={seed} color={color} name={agentName} />
          ),
        )}
        {sent && <UserBubble text={sent} />}
        {pending && sent && (
          <div className="flex items-center gap-3">
            <AgentAvatar seed={seed} color={color} size={32} name={agentName} />
            <div className="flex items-center gap-1 rounded-xl bg-ink-100 px-3 py-3" aria-label={`${agentName} está pensando`}>
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-400"
                  style={{ animationDelay: `${i * 150}ms` }}
                />
              ))}
            </div>
          </div>
        )}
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

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[80%] whitespace-pre-wrap rounded-xl bg-brand-500 px-3 py-2 text-sm text-white">{text}</div>
    </div>
  );
}

function AgentBubble({ m, seed, color, name }: { m: ConvoMessageDTO; seed: string; color: string; name: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(m.body);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Sem permissão da área de transferência: nada a fazer.
    }
  }
  const meta = [
    m.model,
    m.tokensIn !== null ? `${m.tokensIn}+${m.tokensOut ?? 0} tokens` : null,
    m.durationMs !== null ? `${(m.durationMs / 1000).toFixed(1)}s` : null,
  ].filter(Boolean);
  return (
    <div className="flex items-start gap-3">
      <AgentAvatar seed={seed} color={color} size={32} name={name} />
      <div className="min-w-0 max-w-[85%]">
        <div className="rounded-xl bg-ink-100 px-3 py-2 text-ink-900">
          <Markdown>{m.body}</Markdown>
        </div>
        <div className="mt-1 flex items-center gap-3 px-1 text-xs text-ink-400">
          {meta.length > 0 && <span className="font-mono">{meta.join(" · ")}</span>}
          <button type="button" onClick={copy} className="hover:text-ink-700">
            {copied ? "Copiado!" : "Copiar"}
          </button>
        </div>
      </div>
    </div>
  );
}
