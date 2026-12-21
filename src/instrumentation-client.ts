/**
 * Monitoramento de erros no navegador (ADR-0007). Só carrega o SDK quando
 * NEXT_PUBLIC_SENTRY_DSN está definido no build; sem ele, nada é incluído.
 */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  void Promise.all([
    import("@sentry/nextjs"),
    import("@/lib/observability/sentry-options"),
  ]).then(([Sentry, { baseSentryOptions }]) => {
    Sentry.init(baseSentryOptions(dsn));
  });
}
