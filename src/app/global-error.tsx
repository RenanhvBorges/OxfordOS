"use client";

import { useEffect } from "react";

/**
 * Último recurso para erros de renderização (substitui o layout raiz).
 * Reporta ao Sentry só quando NEXT_PUBLIC_SENTRY_DSN está definido no build.
 */
export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
    void import("@sentry/nextjs").then((Sentry) => Sentry.captureException(error));
  }, [error]);

  return (
    <html lang="pt-BR">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: 32 }}>
        <title>Algo deu errado</title>
        <h2>Algo deu errado.</h2>
        <p>O erro foi registrado. Tente de novo; se continuar, avise a equipe.</p>
        {error.digest && <p style={{ color: "#666", fontSize: 12 }}>Código: {error.digest}</p>}
        <button onClick={() => unstable_retry()} style={{ marginTop: 16 }}>
          Tentar de novo
        </button>
      </body>
    </html>
  );
}
