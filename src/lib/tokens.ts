import { createHash, randomBytes } from "crypto";

/**
 * Tokens de acesso (magic link do portal, sessão do portal, convite).
 *
 * O valor bruto só existe na URL/cookie entregue ao usuário. O banco guarda
 * apenas o hash SHA-256: um vazamento do banco (dump, backup) não permite
 * entrar como ninguém. SHA-256 sem salt é adequado aqui porque o token tem
 * 256 bits aleatórios (não é uma senha adivinhável).
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Gera um token novo: `token` vai para o usuário, `hash` vai para o banco. */
export function generateToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("hex");
  return { token, hash: hashToken(token) };
}
