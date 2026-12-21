import { test } from "node:test";
import assert from "node:assert/strict";
import { checkCron, nextCronRun, isValidTimezone } from "@/lib/agents/cron";

test("expressão válida calcula a próxima execução no fuso informado", () => {
  const from = new Date("2026-12-16T12:00:00Z"); // 09h em Brasília
  const next = nextCronRun("0 10 * * *", "America/Sao_Paulo", from);
  assert.equal(next?.toISOString(), "2026-12-16T13:00:00.000Z");
});

test("expressão inválida é recusada", () => {
  const r = checkCron("isso não é cron", "America/Sao_Paulo");
  assert.equal(r.ok, false);
});

test("fuso desconhecido é inválido", () => {
  assert.equal(isValidTimezone("America/Sao_Paulo"), true);
  assert.equal(isValidTimezone("Lugar/Nenhum"), false);
});
