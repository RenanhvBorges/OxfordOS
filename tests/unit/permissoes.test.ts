import { test } from "node:test";
import assert from "node:assert/strict";
import { can } from "@/lib/session";
import { seesEverything, isClientScoped, visibleAreasFor, canAccessArea } from "@/lib/scope";
import { headAreasFor, operatorAreasFor, isHead } from "@/lib/org";
import { PERMISSIONS, ROLES, defaultPermissionsFor } from "@/lib/rbac";
import { makeUser } from "../helpers/user";

test("can: sem usuário ou inativo nunca pode", () => {
  assert.equal(can(null, "tarefas.editar"), false);
  assert.equal(can(makeUser({ isActive: false, isAdmin: true }), "tarefas.editar"), false);
});

test("can: admin pode tudo; demais só o que têm", () => {
  assert.equal(can(makeUser({ isAdmin: true }), "qualquer.coisa"), true);
  const u = makeUser({ permissions: ["tarefas.editar"] });
  assert.equal(can(u, "tarefas.editar"), true);
  assert.equal(can(u, "tarefas.excluir"), false);
});

test("quem vê tudo: admin, ver_todas e heads", () => {
  assert.equal(seesEverything(makeUser({ isAdmin: true })), true);
  assert.equal(seesEverything(makeUser({ permissions: ["tarefas.ver_todas"] })), true);
  assert.equal(seesEverything(makeUser({ roleKeys: ["head_trafego"] })), true);
  assert.equal(seesEverything(makeUser({ roleKeys: ["designer"] })), false);
});

test("PM e gestor de tráfego são restritos por cliente (exceto se veem tudo)", () => {
  assert.equal(isClientScoped(makeUser({ roleKeys: ["pm"] })), true);
  assert.equal(isClientScoped(makeUser({ roleKeys: ["gestor_trafego"] })), true);
  assert.equal(isClientScoped(makeUser({ roleKeys: ["pm"], isAdmin: true })), false);
  assert.equal(isClientScoped(makeUser({ roleKeys: ["designer"] })), false);
});

test("áreas visíveis por cargo", () => {
  assert.equal(visibleAreasFor(makeUser({ isAdmin: true })), "all");
  assert.deepEqual(visibleAreasFor(makeUser({ roleKeys: ["pm"] })), []);
  assert.deepEqual(visibleAreasFor(makeUser({ roleKeys: ["designer"] })), ["design"]);
  assert.equal(canAccessArea(makeUser({ roleKeys: ["editor"] }), "edicao"), true);
  assert.equal(canAccessArea(makeUser({ roleKeys: ["editor"] }), "trafego"), false);
});

test("mapa cargo → área (estrutura Oxford atual)", () => {
  assert.deepEqual(operatorAreasFor(["gestor_trafego"]), ["trafego"]);
  assert.deepEqual(headAreasFor(["head_design"]).sort(), ["design", "edicao"]);
  assert.equal(isHead(["head_ia"]), true);
  assert.equal(isHead(["designer"]), false);
});

test("todo cargo só referencia permissões que existem no catálogo", () => {
  for (const role of ROLES) {
    for (const key of defaultPermissionsFor(role)) {
      assert.ok(key in PERMISSIONS, `${role.key} → ${key} não existe`);
    }
  }
});
