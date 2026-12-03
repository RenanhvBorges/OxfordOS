"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Label } from "@/components/ui";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { deleteOnboardingAction, startOnboardingAction } from "./actions";

export function StartOnboarding({
  clientId,
  today,
  missingRoles,
}: {
  clientId: string;
  today: string;
  missingRoles: string[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [d0, setD0] = useState(today);
  const [error, setError] = useState<string | null>(null);

  function start() {
    setError(null);
    startTransition(async () => {
      const res = await startOnboardingAction(clientId, d0);
      if (!res.ok) setError(res.error ?? "Não foi possível iniciar.");
      else router.refresh();
    });
  }

  return (
    <Card className="space-y-4 p-6">
      <div>
        <h2 className="text-base font-semibold text-ink-900">Iniciar onboarding</h2>
        <p className="mt-1 text-sm text-ink-500">
          As etapas do modelo viram tarefas com prazo em D0 + N dias úteis. O responsável de
          cada etapa vem da Equipe do cliente (PM, Gestor de Tráfego e CS).
        </p>
      </div>
      {missingRoles.length > 0 && (
        <div className="rounded-lg bg-warning-bg p-3 text-sm text-warning">
          Falta alguém na Equipe do cliente: <strong>{missingRoles.join(", ")}</strong>. As
          etapas desses cargos ficarão sem responsável. Ajuste a Equipe na página do cliente
          antes, ou inicie assim mesmo e atribua depois.
        </div>
      )}
      <div className="max-w-xs">
        <Label htmlFor="d0">Data de início (D0)</Label>
        <Input id="d0" type="date" value={d0} onChange={(e) => setD0(e.target.value)} />
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <Button onClick={start} disabled={pending || !d0}>
        {pending
          ? "Gerando tarefas…"
          : missingRoles.length > 0
            ? "Iniciar assim mesmo"
            : "Iniciar onboarding"}
      </Button>
    </Card>
  );
}

export function DeleteOnboarding({ clientId }: { clientId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        Excluir onboarding
      </Button>
      <ConfirmDialog
        open={open}
        title="Excluir o onboarding deste cliente?"
        confirmLabel="Excluir onboarding"
        confirmVariant="danger"
        pending={pending}
        pendingLabel="Excluindo…"
        onCancel={() => setOpen(false)}
        onConfirm={() =>
          startTransition(async () => {
            const res = await deleteOnboardingAction(clientId);
            if (!res.ok) setError(res.error ?? "Não foi possível excluir.");
            else {
              setOpen(false);
              router.refresh();
            }
          })
        }
      >
        <p className="text-sm text-ink-600">
          Todas as tarefas geradas pelo onboarding (inclusive as concluídas) serão excluídas.
          Use isto para recomeçar do zero com o modelo atual. Não dá para desfazer.
        </p>
        {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      </ConfirmDialog>
    </>
  );
}
