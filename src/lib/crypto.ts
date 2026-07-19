import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "crypto";

/**
 * Cifragem simétrica de credenciais (AES-256-GCM). Usada para guardar tokens
 * de API das plataformas dos clientes sem texto puro no banco (requisito §9).
 *
 * A chave deriva de ENCRYPTION_KEY no ambiente. Em produção, use um segredo
 * forte e fora do repositório.
 */
const ALG = "aes-256-gcm";

function getKey(): Buffer {
  const secret =
    process.env.ENCRYPTION_KEY || process.env.BETTER_AUTH_SECRET || "";
  if (!secret) {
    throw new Error("ENCRYPTION_KEY não definida no ambiente.");
  }
  // Deriva 32 bytes de forma determinística a partir do segredo.
  return scryptSync(secret, "oxfordos-cred-salt", 32);
}

/** Cifra um texto. Retorna "iv:authTag:ciphertext" em base64. */
export function encrypt(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALG, getKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("base64"), tag.toString("base64"), enc.toString("base64")].join(
    ":",
  );
}

/** Decifra o formato produzido por encrypt(). */
export function decrypt(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split(":");
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error("Credencial cifrada em formato inválido.");
  }
  const decipher = createDecipheriv(
    ALG,
    getKey(),
    Buffer.from(ivB64, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return dec.toString("utf8");
}

/** Mascara uma credencial para exibição (mostra só os últimos 4 caracteres). */
export function maskCredential(value: string): string {
  if (value.length <= 4) return "••••";
  return "••••" + value.slice(-4);
}
