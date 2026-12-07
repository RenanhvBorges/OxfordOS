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
 * Formato atual: "v1:salt:iv:authTag:ciphertext" (base64). A chave deriva de
 * ENCRYPTION_KEY com um salt aleatório por valor.
 *
 * Rotação de chave: defina a nova em ENCRYPTION_KEY e a antiga em
 * ENCRYPTION_KEY_PREVIOUS. A leitura tenta as duas; a gravação usa só a
 * nova. Depois de recadastrar/regravar as credenciais, remova a antiga.
 *
 * Compatibilidade: valores do formato antigo ("iv:authTag:ciphertext", salt
 * fixo, chave podendo vir de BETTER_AUTH_SECRET) continuam legíveis.
 */
const ALG = "aes-256-gcm";
const VERSION = "v1";
const LEGACY_SALT = "oxfordos-cred-salt";

const keyCache = new Map<string, Buffer>();
function deriveKey(secret: string, salt: string | Buffer): Buffer {
  const id = `${secret}\u0000${salt.toString("base64")}`;
  let key = keyCache.get(id);
  if (!key) {
    key = scryptSync(secret, salt, 32);
    keyCache.set(id, key);
  }
  return key;
}

/** Chave usada para cifrar. Sem fallback: credencial exige chave própria. */
function currentSecret(): string {
  const secret = process.env.ENCRYPTION_KEY;
  if (!secret || secret.length < 32) {
    throw new Error(
      "ENCRYPTION_KEY ausente ou curta (mínimo 32 caracteres). Gere com: openssl rand -base64 48",
    );
  }
  return secret;
}

/** Segredos aceitos na leitura, do mais novo ao mais antigo. */
function readSecrets(includeLegacyFallback: boolean): string[] {
  const list = [process.env.ENCRYPTION_KEY, process.env.ENCRYPTION_KEY_PREVIOUS];
  if (includeLegacyFallback) list.push(process.env.BETTER_AUTH_SECRET);
  return [...new Set(list.filter((s): s is string => !!s))];
}

/** Cifra um texto no formato versionado atual. */
export function encrypt(plaintext: string): string {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALG, deriveKey(currentSecret(), salt), iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, salt, iv, tag, enc].map((p) =>
    typeof p === "string" ? p : p.toString("base64"),
  ).join(":");
}

function tryDecrypt(key: Buffer, iv: string, tag: string, data: string): string | null {
  try {
    const decipher = createDecipheriv(ALG, key, Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(data, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null; // chave errada ou dado adulterado (GCM falha na autenticação)
  }
}

/** Decifra valores do formato atual ou do legado. */
export function decrypt(payload: string): string {
  const parts = payload.split(":");

  if (parts[0] === VERSION && parts.length === 5) {
    const [, salt, iv, tag, data] = parts;
    for (const secret of readSecrets(false)) {
      const out = tryDecrypt(deriveKey(secret, Buffer.from(salt, "base64")), iv, tag, data);
      if (out !== null) return out;
    }
    throw new Error("Não foi possível decifrar a credencial (chave incorreta?).");
  }

  if (parts.length === 3) {
    const [iv, tag, data] = parts;
    for (const secret of readSecrets(true)) {
      const out = tryDecrypt(deriveKey(secret, LEGACY_SALT), iv, tag, data);
      if (out !== null) return out;
    }
    throw new Error("Não foi possível decifrar a credencial (chave incorreta?).");
  }

  throw new Error("Credencial cifrada em formato inválido.");
}

/** Mascara uma credencial para exibição (mostra só os últimos 4 caracteres). */
export function maskCredential(value: string): string {
  if (value.length <= 4) return "••••";
  return "••••" + value.slice(-4);
}
