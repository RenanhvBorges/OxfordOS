"use client";

import { useState, useTransition } from "react";
import { Button, Input, Label, Card } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

const MIN = 10;

export function ChangePasswordForm() {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const el = e.currentTarget;
    const form = new FormData(el);
    const currentPassword = String(form.get("current") ?? "");
    const newPassword = String(form.get("new") ?? "");
    const confirm = String(form.get("confirm") ?? "");
    if (newPassword.length < MIN) {
      setMsg({ ok: false, text: `A nova senha precisa de pelo menos ${MIN} caracteres.` });
      return;
    }
    if (newPassword !== confirm) {
      setMsg({ ok: false, text: "A confirmação não confere com a nova senha." });
      return;
    }
    startTransition(async () => {
      // Encerra as sessões em outros dispositivos: se a senha vazou, quem a
      // usou perde o acesso na hora.
      const { error } = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (error) {
        setMsg({
          ok: false,
          text:
            error.status === 429
              ? "Muitas tentativas. Aguarde alguns minutos."
              : "Senha atual incorreta ou nova senha inválida.",
        });
        return;
      }
      el.reset();
      setMsg({ ok: true, text: "Senha alterada. Outros dispositivos foram desconectados." });
    });
  }

  return (
    <Card className="max-w-md p-6">
      <h2 className="mb-4 text-base font-semibold">Trocar senha</h2>
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <Label htmlFor="current">Senha atual</Label>
          <Input id="current" name="current" type="password" autoComplete="current-password" required />
        </div>
        <div>
          <Label htmlFor="new">Nova senha</Label>
          <Input id="new" name="new" type="password" autoComplete="new-password" minLength={MIN} required />
        </div>
        <div>
          <Label htmlFor="confirm">Confirme a nova senha</Label>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={MIN} required />
        </div>
        {msg && (
          <p
            className={`rounded-lg px-3 py-2 text-sm ${
              msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"
            }`}
          >
            {msg.text}
          </p>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Trocar senha"}
        </Button>
      </form>
    </Card>
  );
}
