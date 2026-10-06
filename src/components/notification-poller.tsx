"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

interface Summary {
  unread: number;
  chatUnread: number;
  latest: { id: string; title: string; body: string | null; href: string | null }[];
}

const INTERVAL_MS = 60_000;

/**
 * Consulta as notificações a cada minuto (e ao voltar para a aba). Se chegou
 * algo novo: atualiza os contadores do menu, mostra um aviso na tela e põe o
 * número de não lidas no título da aba.
 */
export function NotificationPoller({
  initialUnread,
  initialChatUnread,
}: {
  initialUnread: number;
  initialChatUnread: number;
}) {
  const router = useRouter();
  const lastUnread = useRef(initialUnread);
  const lastChatUnread = useRef(initialChatUnread);
  const [toast, setToast] = useState<Summary["latest"][number] | null>(null);

  useEffect(() => {
    const base = document.title.replace(/^\(\d+\)\s*/, "");
    const setTitle = (n: number) => {
      document.title = n > 0 ? `(${n}) ${base}` : base;
    };
    setTitle(initialUnread + initialChatUnread);

    let stopped = false;
    async function check() {
      try {
        const res = await fetch("/api/notificacoes/resumo", { cache: "no-store" });
        if (!res.ok || stopped) return;
        const data = (await res.json()) as Summary;
        setTitle(data.unread + data.chatUnread);
        if (data.unread > lastUnread.current && data.latest[0]) {
          setToast(data.latest[0]);
        }
        if (data.unread !== lastUnread.current || data.chatUnread !== lastChatUnread.current) {
          router.refresh();
        }
        lastUnread.current = data.unread;
        lastChatUnread.current = data.chatUnread;
      } catch {
        /* sem rede: tenta no próximo ciclo */
      }
    }

    const timer = setInterval(check, INTERVAL_MS);
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    check();
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [initialUnread, initialChatUnread, router]);

  if (!toast) return null;
  return (
    <div className="fixed bottom-6 right-6 z-50 w-80 rounded-xl border border-ink-200 bg-white p-4 shadow-xl">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink-900">{toast.title}</p>
          {toast.body && <p className="mt-0.5 text-xs text-ink-600">{toast.body}</p>}
          <Link
            href={toast.href ?? "/notificacoes"}
            onClick={() => setToast(null)}
            className="mt-2 inline-block text-xs font-medium text-brand-600 hover:underline"
          >
            Abrir
          </Link>
        </div>
        <button
          onClick={() => setToast(null)}
          aria-label="Fechar aviso"
          className="text-ink-400 hover:text-ink-700"
        >
          ×
        </button>
      </div>
    </div>
  );
}
