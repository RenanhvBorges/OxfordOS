"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { decideAction } from "./actions";

interface DeliverableView {
  id: string;
  title: string;
  description: string | null;
  links: { url: string; title: string | null }[];
}

export function ApprovalItem({ deliverable }: { deliverable: DeliverableView }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [comment, setComment] = useState("");
  // Decisão aguardando confirmação no pop-up (null = pop-up fechado).
  const [confirming, setConfirming] = useState<"aprovado" | "reprovado" | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  function ask(decision: "aprovado" | "reprovado") {
    // Reprovar exige comentário (para o time saber o que ajustar).
    if (decision === "reprovado" && !comment.trim()) {
      setError("Conte no comentário o que precisa ajustar para reprovar.");
      return;
    }
    setError(null);
    setConfirming(decision);
  }

  function confirm() {
    if (!confirming || pending) return;
    const decision = confirming;
    startTransition(async () => {
      const res = await decideAction(deliverable.id, decision, comment);
      setConfirming(null);
      if (!res.ok) setError(res.error ?? "Falha ao registrar.");
      else router.refresh();
    });
  }

  return (
    <Card className="p-6">
      <h3 className="font-display text-xl text-ink-950">{deliverable.title}</h3>
      {deliverable.description && (
        <p className="mt-1 text-sm text-ink-600">{deliverable.description}</p>
      )}

      {deliverable.links.length > 0 && (
        <div className="mt-4">
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-ink-400">
            Materiais
          </p>
          <ul className="space-y-1">
            {deliverable.links.map((l, i) => (
              <li key={i}>
                <a
                  href={l.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-brand-600 hover:underline"
                >
                  {l.title || l.url} ↗
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4">
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Comentário (obrigatório se reprovar)"
          className="min-h-20 w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
        />
      </div>

      {error && <p className="mt-2 text-sm text-danger">{error}</p>}

      <div className="mt-3 flex gap-2">
        <Button onClick={() => ask("aprovado")} disabled={pending}>
          Aprovar
        </Button>
        <Button
          variant="secondary"
          onClick={() => ask("reprovado")}
          disabled={pending}
        >
          Reprovar
        </Button>
      </div>

      <ConfirmDialog
        open={confirming !== null}
        title={confirming === "aprovado" ? "Confirmar aprovação?" : "Confirmar reprovação?"}
        confirmLabel={confirming === "aprovado" ? "Sim, aprovar" : "Sim, reprovar"}
        confirmVariant={confirming === "aprovado" ? "primary" : "danger"}
        pending={pending}
        onConfirm={confirm}
        onCancel={() => setConfirming(null)}
      >
        <p>
          Você está {confirming === "aprovado" ? "aprovando" : "reprovando"}{" "}
          <strong>{deliverable.title}</strong>.
        </p>
        {comment.trim() && (
          <p className="mt-2 rounded-lg bg-paper px-3 py-2 italic">“{comment.trim()}”</p>
        )}
        <p className="mt-2">
          A decisão fica registrada no histórico e não pode ser desfeita.
        </p>
      </ConfirmDialog>
    </Card>
  );
}
