"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { AgentAvatar, AgentTag } from "@/components/agent-avatar";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui";
import { colorByKey } from "@/lib/agents/appearance";
import type { ChatMessageDTO } from "@/lib/chat-service";
import { TZ } from "@/lib/dates";
import { deleteChatMessageAction, sendChatMessageAction } from "../actions";

const POLL_MS = 4_000;
const MAX_BODY = 4000;
/** Mensagens da mesma pessoa em até 5 min ficam agrupadas. */
const GROUP_MS = 5 * 60_000;

const fmtTime = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const fmtDay = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "2-digit",
  month: "long",
  timeZone: TZ,
});
const dayKey = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600_000).toISOString().slice(0, 10);

function dayLabel(iso: string): string {
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  const k = dayKey(iso);
  if (k === today) return "Hoje";
  if (k === yesterday) return "Ontem";
  return fmtDay.format(new Date(iso));
}

const URL_RE = /(https?:\/\/[^\s<>"']+)/g;

/** Texto com links clicáveis (sem HTML bruto: só elementos React). */
function Linkified({ text }: { text: string }) {
  return (
    <>
      {text.split(URL_RE).map((part, i) =>
        i % 2 === 1 ? (
          <a
            key={i}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            className="text-brand-600 underline break-all"
          >
            {part}
          </a>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0])
    .join("")
    .toUpperCase();
}

/** Junta o que veio do servidor com mensagens enviadas agora que o servidor ainda não devolveu. */
function merge(server: ChatMessageDTO[], local: ChatMessageDTO[]): ChatMessageDTO[] {
  const ids = new Set(server.map((m) => m.id));
  const lastServer = server.at(-1)?.createdAt ?? "";
  const extra = local.filter((m) => !ids.has(m.id) && m.createdAt > lastServer);
  return [...server, ...extra];
}

export function ChatPanel({
  clientId,
  clientName,
  readOnly,
  initialMessages,
  currentUserId,
  isAdmin,
}: {
  clientId: string;
  clientName: string;
  readOnly: boolean;
  initialMessages: ChatMessageDTO[];
  currentUserId: string;
  isAdmin: boolean;
}) {
  const [messages, setMessages] = useState(initialMessages);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, startSending] = useTransition();
  const [toDelete, setToDelete] = useState<ChatMessageDTO | null>(null);
  const [deleting, startDeleting] = useTransition();

  const listRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Rola para o fim quando chega algo e a pessoa já estava no fim.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const el = listRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const poll = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const res = await fetch(`/api/chat/${clientId}?visto=1`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { messages: ChatMessageDTO[] };
      setMessages(merge(data.messages, messagesRef.current));
    } catch {
      /* sem rede: tenta no próximo ciclo */
    }
  }, [clientId]);

  useEffect(() => {
    const timer = setInterval(poll, POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [poll]);

  function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setError(null);
    startSending(async () => {
      const res = await sendChatMessageAction(clientId, body);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setDraft("");
      stickRef.current = true;
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
    });
  }

  function confirmDelete() {
    if (!toDelete) return;
    const target = toDelete;
    startDeleting(async () => {
      const res = await deleteChatMessageAction(target.id);
      if (!res.ok) setError(res.error ?? "Não foi possível apagar.");
      else
        setMessages((prev) =>
          prev.map((m) => (m.id === target.id ? { ...m, deleted: true, body: "" } : m)),
        );
      setToDelete(null);
    });
  }

  return (
    <>
      <header className="border-b border-ink-100 px-5 py-3">
        <h2 className="truncate text-base font-semibold text-ink-900"># {clientName}</h2>
        <p className="text-xs text-ink-500">Chat da equipe com acesso a este cliente</p>
      </header>

      <div ref={listRef} onScroll={onScroll} className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-5 py-4">
        {messages.length === 0 && (
          <p className="py-10 text-center text-sm text-ink-500">
            Nenhuma mensagem ainda. Comece a conversa sobre {clientName}.
          </p>
        )}
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);
          const grouped =
            !newDay &&
            prev &&
            prev.userId === m.userId &&
            Boolean(prev.agent) === Boolean(m.agent) &&
            prev.authorName === m.authorName &&
            new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < GROUP_MS;
          const mine = m.userId === currentUserId;
          const canDelete = !m.deleted && (mine || isAdmin) && !readOnly;
          return (
            <div key={m.id}>
              {newDay && (
                <div className="my-3 flex items-center gap-3 text-xs text-ink-400">
                  <span className="h-px flex-1 bg-ink-100" />
                  <span className="capitalize">{dayLabel(m.createdAt)}</span>
                  <span className="h-px flex-1 bg-ink-100" />
                </div>
              )}
              <div className={`group flex gap-3 rounded-lg px-2 py-0.5 hover:bg-ink-50 ${grouped ? "" : "mt-2"}`}>
                <div className="w-8 shrink-0">
                  {!grouped && m.agent && (
                    <AgentAvatar seed={m.agent.seed} color={m.agent.color} size={32} name={m.authorName} />
                  )}
                  {!grouped && !m.agent && (
                    <span
                      className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold ${
                        mine ? "bg-brand-500 text-white" : "bg-ink-100 text-ink-700"
                      }`}
                    >
                      {initials(m.authorName)}
                    </span>
                  )}
                </div>
                <div
                  className={`min-w-0 flex-1 ${m.agent ? "border-l-2 pl-3" : ""}`}
                  style={m.agent ? { borderColor: colorByKey(m.agent.color).main } : undefined}
                >
                  {!grouped && (
                    <p className="flex flex-wrap items-center gap-x-1.5 text-sm">
                      <span className="font-semibold text-ink-900">{m.authorName}</span>
                      {m.agent && <AgentTag color={m.agent.color} />}
                      <span className="text-xs text-ink-400">{fmtTime.format(new Date(m.createdAt))}</span>
                    </p>
                  )}
                  {m.deleted ? (
                    <p className="text-sm italic text-ink-400">Mensagem apagada</p>
                  ) : m.agent ? (
                    <Markdown className="text-ink-800">{m.body}</Markdown>
                  ) : (
                    <p className="whitespace-pre-wrap break-words text-sm text-ink-800">
                      <Linkified text={m.body} />
                    </p>
                  )}
                </div>
                {canDelete && (
                  <button
                    onClick={() => setToDelete(m)}
                    className="invisible shrink-0 self-start rounded px-1.5 py-0.5 text-xs text-ink-400 hover:bg-white hover:text-danger group-hover:visible"
                    title="Apagar mensagem"
                  >
                    Apagar
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <footer className="border-t border-ink-100 p-3">
        {readOnly ? (
          <p className="px-2 py-2 text-sm text-ink-500">Cliente inativo: o chat ficou somente leitura.</p>
        ) : (
          <>
            {error && <p className="mb-2 px-1 text-sm text-danger">{error}</p>}
            <div className="flex items-end gap-2">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
                rows={2}
                maxLength={MAX_BODY}
                placeholder={`Mensagem para #${clientName} — Enter envia, Shift+Enter quebra a linha`}
                className="min-h-[2.75rem] flex-1 resize-none rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
              />
              <Button onClick={send} disabled={sending || !draft.trim()}>
                {sending ? "Enviando…" : "Enviar"}
              </Button>
            </div>
          </>
        )}
      </footer>

      <ConfirmDialog
        open={toDelete !== null}
        title="Apagar mensagem?"
        confirmLabel="Apagar"
        confirmVariant="danger"
        pending={deleting}
        pendingLabel="Apagando…"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      >
        <p>A mensagem some da conversa para todos. Isso não pode ser desfeito.</p>
      </ConfirmDialog>
    </>
  );
}
