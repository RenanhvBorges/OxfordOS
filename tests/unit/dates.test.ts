import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLocalInput, toLocalInput, toLocalDay } from "@/lib/dates";

test("entrada local é interpretada em Brasília", () => {
  assert.equal(parseLocalInput("2026-12-16T10:30")?.toISOString(), "2026-12-16T13:30:00.000Z");
  assert.equal(parseLocalInput("2026-12-16")?.toISOString(), "2026-12-16T03:00:00.000Z");
});

test("entrada vazia ou inválida vira null", () => {
  assert.equal(parseLocalInput(""), null);
  assert.equal(parseLocalInput(null), null);
  assert.equal(parseLocalInput("não é data"), null);
});

test("ida e volta preserva o valor do input", () => {
  assert.equal(toLocalInput(parseLocalInput("2026-12-16T10:30")), "2026-12-16T10:30");
  assert.equal(toLocalInput(null), null);
});

test("dia local considera o fuso (01h UTC ainda é o dia anterior)", () => {
  assert.equal(toLocalDay(new Date("2026-12-17T01:00:00Z")), "2026-12-16");
});
