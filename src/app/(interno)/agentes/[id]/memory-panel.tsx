"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { MAX_MEMORY_CHARS } from "@/lib/agents/doc-paths";
import { saveMemoryAction } from "./actions";

export function MemoryPanel({ agentId, initial, hasTool }: { agentId: string; initial: string; hasTool: boolean }) {
  const router = useRouter();
  const [text, setText] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Card className="space-y-3 p-5">
      <p className="text-sm text-ink-600">
        Anotações que o agente carrega em toda execução (rotinas, preferências, o que já foi feito). Você pode editar à
        mão; {hasTool ? "o agente também a atualiza sozinho." : "ative a ferramenta “Atualizar a própria memória” para o agente também escrever aqui."}
      </p>
      <textarea
        rows={12}
        value={text}
        maxLength={MAX_MEMORY_CHARS}
        onChange={(e) => setText(e.target.value)}
        className="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
        placeholder="Memória vazia."
      />
      <div className="flex items-center gap-3">
        <Button
          size="sm"
          disabled={pending || text === initial}
          onClick={() => {
            setMsg(null);
            startTransition(async () => {
              const res = await saveMemoryAction(agentId, text);
              setMsg({ ok: res.ok, text: res.ok ? (res.message ?? "Salvo.") : (res.error ?? "Erro.") });
              if (res.ok) router.refresh();
            });
          }}
        >
          Salvar memória
        </Button>
        <span className="text-xs text-ink-500">
          {text.length}/{MAX_MEMORY_CHARS}
        </span>
        {msg && <span className={`text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</span>}
      </div>
    </Card>
  );
}
