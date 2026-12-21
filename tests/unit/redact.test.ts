import { test } from "node:test";
import assert from "node:assert/strict";
import { redact, redactText, serializeError, REDACTED } from "@/lib/observability/redact";
import { scrubEvent, scrubBreadcrumb } from "@/lib/observability/sentry-options";
import type { ErrorEvent } from "@sentry/nextjs";

test("remove tokens em URLs e cabeçalhos dentro de texto", () => {
  const t = redactText("GET https://graph.facebook.com/v21.0/act_1?access_token=EAAB123&fields=x Bearer abc.def");
  assert.ok(!t.includes("EAAB123"));
  assert.ok(!t.includes("abc.def"));
  assert.ok(t.includes("fields=x"));
});

test("remove e-mails", () => {
  assert.equal(redactText("usuário fulano@empresa.com.br falhou"), "usuário [e-mail] falhou");
});

test("campos sensíveis somem; demais ficam", () => {
  const out = redact({ userId: "u1", accessToken: "x", nested: { clientSecret: "y", email: "a@b.co", ok: 1 } });
  assert.deepEqual(out, { userId: "u1", accessToken: REDACTED, nested: { clientSecret: REDACTED, email: REDACTED, ok: 1 } });
});

test("objetos circulares não travam", () => {
  const a: Record<string, unknown> = { id: 1 };
  a.self = a;
  assert.deepEqual(redact(a), { id: 1, self: "[circular]" });
});

test("erro serializado sem segredos na mensagem", () => {
  const e = serializeError(new Error("falhou com key=SEGREDO"));
  assert.equal(e.name, "Error");
  assert.ok(!String(e.message).includes("SEGREDO"));
});

test("evento do Sentry perde cookies, corpo, query e dados do usuário", () => {
  const ev = scrubEvent({
    type: undefined,
    request: {
      url: "https://app/x?token=abc",
      query_string: "token=abc",
      cookies: { s: "1" },
      data: { senha: "1" },
      headers: { authorization: "Bearer x", cookie: "s=1", "user-agent": "ua" },
    },
    user: { id: "u1", email: "a@b.co", ip_address: "1.2.3.4" },
    exception: { values: [{ type: "Error", value: "falha para a@b.co" }] },
  } as ErrorEvent);
  assert.equal(ev.request?.url, "https://app/x");
  assert.equal(ev.request?.cookies, undefined);
  assert.equal(ev.request?.data, undefined);
  assert.deepEqual(ev.request?.headers, { "user-agent": "ua" });
  assert.deepEqual(ev.user, { id: "u1" });
  assert.equal(ev.exception?.values?.[0].value, "falha para [e-mail]");
});

test("breadcrumbs de console e clique são descartados", () => {
  assert.equal(scrubBreadcrumb({ category: "console", message: "x" }), null);
  assert.equal(scrubBreadcrumb({ category: "ui.click", message: "x" }), null);
  assert.deepEqual(scrubBreadcrumb({ category: "fetch", data: { url: "https://a?access_token=1" } }), {
    category: "fetch",
    data: { url: `https://a?access_token=${REDACTED}` },
  });
});
