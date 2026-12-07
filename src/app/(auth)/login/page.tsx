"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "@/lib/auth-client";
import { Button, Input, Label, Card } from "@/components/ui";
import { safeInternalPath } from "@/lib/validation";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  // Só caminhos internos: "?next=https://golpe.com" não pode tirar o usuário do app.
  const next = safeInternalPath(params.get("next"));
  const justActivated = params.get("ativado") === "1";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { error } = await signIn.email({ email, password });
      if (error) {
        setError(
          error.status === 429
            ? "Muitas tentativas. Aguarde alguns minutos e tente de novo."
            : "E-mail ou senha inválidos.",
        );
        return;
      }
      router.push(next);
      router.refresh();
    } catch {
      setError("Não foi possível conectar. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="p-7">
      <h2 className="mb-1 font-display text-3xl text-ink-950">Entrar</h2>
      <p className="mb-6 text-sm text-ink-500">
        Acesse com seu e-mail corporativo.
      </p>
      {justActivated && (
        <p className="mb-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
          Acesso ativado! Faça login com sua nova senha.
        </p>
      )}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <Label htmlFor="email">E-mail</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="voce@suaagencia.com"
          />
        </div>
        <div>
          <Label htmlFor="password">Senha</Label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? "Entrando…" : "Entrar"}
        </Button>
      </form>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<Card className="p-6 text-sm text-ink-500">Carregando…</Card>}>
      <LoginForm />
    </Suspense>
  );
}
