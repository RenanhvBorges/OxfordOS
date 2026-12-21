import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedTransitions, isOverdue, nextDue } from "@/lib/tasks";

test("em execução vai para aprovação do cliente só se exigida", () => {
  assert.ok(allowedTransitions("em_execucao", true).includes("em_aprovacao_cliente"));
  assert.ok(!allowedTransitions("em_execucao", true).includes("concluida"));
  assert.ok(allowedTransitions("em_execucao", false).includes("concluida"));
});

test("concluída só reabre para execução", () => {
  assert.deepEqual(allowedTransitions("concluida", false), ["em_execucao"]);
});

test("atraso: sem prazo, concluída ou aguardando cliente não atrasam", () => {
  const ontem = new Date(Date.now() - 86_400_000);
  assert.equal(isOverdue(null, "a_fazer"), false);
  assert.equal(isOverdue(ontem, "concluida"), false);
  assert.equal(isOverdue(ontem, "aguardando_cliente"), false);
  assert.equal(isOverdue(ontem, "a_fazer"), true);
});

test("próximo prazo da recorrência", () => {
  const base = new Date(2026, 0, 31, 12);
  assert.equal(nextDue(base, "diaria").getDate(), 1);
  assert.equal(nextDue(base, "semanal").getDate(), 7);
  assert.equal(nextDue(base, "nenhuma").getTime(), base.getTime());
});
