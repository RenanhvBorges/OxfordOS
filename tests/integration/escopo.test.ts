import { resetAndMigrate } from "../helpers/test-db";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/db";
import { users, clients, clientMembers, tasks, OXFORD_ORG_ID } from "@/db/schema";
import { withTenant } from "@/lib/db/tenant";
import { visibleClientIdsFor, canViewTask, canAccessClient } from "@/lib/scope";
import { makeUser } from "../helpers/user";

let pmId: string, gestorId: string, designerId: string, outroId: string;
let clienteDoPm: string, clienteDoGestor: string, clienteAlheio: string;

before(async () => {
  await resetAndMigrate();
  const created = await db
    .insert(users)
    .values([
      { name: "PM", email: "pm@example.test" },
      { name: "Gestor", email: "gestor@example.test" },
      { name: "Designer", email: "designer@example.test" },
      { name: "Outro", email: "outro@example.test" },
    ])
    .returning({ id: users.id });
  [pmId, gestorId, designerId, outroId] = created.map((u) => u.id);
  // Tabelas da organização: com RLS (modo papel do app) só gravam com a org marcada.
  const cs = await withTenant(OXFORD_ORG_ID, (tx) =>
    tx
      .insert(clients)
      .values([
        { name: "Do PM", pmId },
        { name: "Do Gestor", pmId: outroId },
        { name: "Alheio", pmId: outroId },
      ])
      .returning({ id: clients.id }),
  );
  [clienteDoPm, clienteDoGestor, clienteAlheio] = cs.map((c) => c.id);
  await withTenant(OXFORD_ORG_ID, (tx) =>
    tx.insert(clientMembers).values({ clientId: clienteDoGestor, userId: gestorId }),
  );
});

after(async () => {
  // Encerra o pool do cliente global para o processo de teste terminar.
  await (db.$client as { end: () => Promise<void> }).end();
});

test("PM vê só os clientes em que é PM", async () => {
  const pm = makeUser({ id: pmId, roleKeys: ["pm"] });
  assert.deepEqual(await visibleClientIdsFor(pm), [clienteDoPm]);
  assert.equal(await canAccessClient(pm, clienteAlheio), false);
});

test("gestor de tráfego vê só os clientes em que está elencado", async () => {
  const gestor = makeUser({ id: gestorId, roleKeys: ["gestor_trafego"] });
  assert.deepEqual(await visibleClientIdsFor(gestor), [clienteDoGestor]);
});

test("admin vê todos", async () => {
  assert.equal(await visibleClientIdsFor(makeUser({ isAdmin: true })), "all");
});

test("tarefa: operador vê a fila da sua área, não a de outra", async () => {
  const designer = makeUser({ id: designerId, roleKeys: ["designer"] });
  const base = { assigneeId: outroId, createdBy: outroId, clientId: clienteAlheio, parentTaskId: null };
  assert.equal(await canViewTask(designer, { ...base, area: "design" }), true);
  assert.equal(await canViewTask(designer, { ...base, area: "trafego" }), false);
});

test("subtarefa herda a visibilidade da tarefa-mãe", async () => {
  const [mae] = await withTenant(OXFORD_ORG_ID, (tx) =>
    tx
      .insert(tasks)
      .values({ title: "Mãe", area: "design", clientId: clienteAlheio, createdBy: outroId })
      .returning(),
  );
  const designer = makeUser({ id: designerId, roleKeys: ["designer"] });
  const sub = { assigneeId: outroId, createdBy: outroId, clientId: clienteAlheio, area: "geral", parentTaskId: mae.id };
  assert.equal(await canViewTask(designer, sub), true);
  const pm = makeUser({ id: pmId, roleKeys: ["pm"] });
  assert.equal(await canViewTask(pm, sub), false);
});

test("usuário inativo não vê nada", async () => {
  const inativo = makeUser({ id: designerId, roleKeys: ["designer"], isActive: false });
  const t = { assigneeId: designerId, createdBy: designerId, clientId: null, area: "design", parentTaskId: null };
  assert.equal(await canViewTask(inativo, t), false);
});
