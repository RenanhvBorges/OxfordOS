import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { encrypt, decrypt, maskCredential } from "@/lib/crypto";

beforeEach(() => {
  process.env.ENCRYPTION_KEY = "chave-de-teste-1";
});

test("cifra e decifra (ida e volta)", () => {
  const payload = encrypt("token-secreto");
  assert.notEqual(payload, "token-secreto");
  assert.equal(decrypt(payload), "token-secreto");
});

test("cada cifragem usa IV novo", () => {
  assert.notEqual(encrypt("mesmo texto"), encrypt("mesmo texto"));
});

test("texto cifrado adulterado falha (GCM autentica)", () => {
  const [iv, tag, data] = encrypt("abc").split(":");
  const flipped = Buffer.from(data, "base64");
  flipped[0] ^= 0xff;
  assert.throws(() => decrypt([iv, tag, flipped.toString("base64")].join(":")));
});

test("chave diferente não decifra", () => {
  const payload = encrypt("abc");
  process.env.ENCRYPTION_KEY = "outra-chave";
  assert.throws(() => decrypt(payload));
});

test("formato inválido dá erro claro", () => {
  assert.throws(() => decrypt("sem-separadores"), /formato inválido/);
});

test("sem chave no ambiente falha fechado", () => {
  const saved = process.env.BETTER_AUTH_SECRET;
  delete process.env.ENCRYPTION_KEY;
  delete process.env.BETTER_AUTH_SECRET;
  try {
    assert.throws(() => encrypt("x"), /ENCRYPTION_KEY/);
  } finally {
    if (saved !== undefined) process.env.BETTER_AUTH_SECRET = saved;
  }
});

test("máscara mostra só os 4 últimos caracteres", () => {
  assert.equal(maskCredential("abcdef1234"), "••••1234");
  assert.equal(maskCredential("abc"), "••••");
});
