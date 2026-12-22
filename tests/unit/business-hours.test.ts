import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addBusinessMinutes,
  businessMinutesBetween,
  businessDayAt,
  formatBusinessMinutes,
} from "@/lib/business-hours";

// Horários em Brasília (UTC-3). 2026-12-18 é sexta-feira.
const br = (s: string) => new Date(`${s}:00-03:00`);

test("soma dentro do expediente", () => {
  assert.deepEqual(addBusinessMinutes(br("2026-12-16T10:00"), 60), br("2026-12-16T11:00"));
});

test("antes do expediente começa às 9h", () => {
  assert.deepEqual(addBusinessMinutes(br("2026-12-16T07:00"), 30), br("2026-12-16T09:30"));
});

test("sexta à tarde atravessa o fim de semana", () => {
  // 17h de sexta + 2h úteis = 1h na sexta + 1h na segunda → segunda 10h.
  assert.deepEqual(addBusinessMinutes(br("2026-12-18T17:00"), 120), br("2026-12-21T10:00"));
});

test("24 horas úteis = 2 dias e 6h de expediente", () => {
  // Expediente de 9h/dia: 24h = qua 9h → sex 15h.
  assert.deepEqual(addBusinessMinutes(br("2026-12-16T09:00"), 24 * 60), br("2026-12-18T15:00"));
});

test("minutos entre datas ignoram fim de semana e é simétrico no sinal", () => {
  const a = br("2026-12-18T17:00");
  const b = br("2026-12-21T10:00");
  assert.equal(businessMinutesBetween(a, b), 120);
  assert.equal(businessMinutesBetween(b, a), -120);
});

test("D+N em dias úteis pula fim de semana", () => {
  assert.deepEqual(businessDayAt(br("2026-12-18T12:00"), 1, 18), br("2026-12-21T18:00"));
  // Sábado: D+0 vira segunda.
  assert.deepEqual(businessDayAt(br("2026-12-19T12:00"), 0, 9), br("2026-12-21T09:00"));
});

test("formatação de minutos", () => {
  assert.equal(formatBusinessMinutes(45), "45min");
  assert.equal(formatBusinessMinutes(120), "2h");
  assert.equal(formatBusinessMinutes(-150), "2h 30min");
});
