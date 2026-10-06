"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { ChatSummary } from "@/lib/chat-service";

const POLL_MS = 10_000;

/** Barra lateral do chat: um item por cliente, com não lidas (atualiza sozinha). */
export function ChatList({ initial }: { initial: ChatSummary[] }) {
  const pathname = usePathname();
  const [chats, setChats] = useState(initial);

  useEffect(() => {
    let stopped = false;
    async function refresh() {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/chat/resumo", { cache: "no-store" });
        if (!res.ok || stopped) return;
        const data = (await res.json()) as { chats: ChatSummary[] };
        setChats(data.chats);
      } catch {
        /* tenta no próximo ciclo */
      }
    }
    const timer = setInterval(refresh, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);

  if (chats.length === 0) {
    return (
      <p className="p-4 text-sm text-ink-500">
        Você não tem clientes com chat. O chat de cada cliente aparece para quem tem acesso a ele.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-ink-100">
      {chats.map((c) => {
        const active = pathname === `/chat/${c.clientId}`;
        return (
          <li key={c.clientId}>
            <Link
              href={`/chat/${c.clientId}`}
              className={`block px-4 py-3 transition-colors ${
                active ? "bg-brand-50" : "hover:bg-ink-50"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`truncate text-sm ${
                    c.unread > 0 ? "font-semibold text-ink-950" : "font-medium text-ink-800"
                  }`}
                >
                  {c.clientName}
                </span>
                {c.unread > 0 && (
                  <span className="shrink-0 rounded-full bg-accent-500 px-1.5 text-[11px] font-semibold leading-5 text-white">
                    {c.unread > 99 ? "99+" : c.unread}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-ink-500">
                {c.lastPreview ?? "Sem mensagens ainda"}
              </p>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
