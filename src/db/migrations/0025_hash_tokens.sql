-- Tokens de acesso passam a ser guardados só como hash SHA-256 (hex).
-- Converte os existentes para que sessões do portal, magic links e convites
-- ainda válidos continuem funcionando depois do deploy. Tokens novos já são
-- gravados como hash pela aplicação (src/lib/tokens.ts).
-- Roda uma única vez (registro em drizzle.__drizzle_migrations).
UPDATE "invitations" SET "token" = encode(sha256(convert_to("token", 'UTF8')), 'hex');--> statement-breakpoint
UPDATE "client_magic_links" SET "token" = encode(sha256(convert_to("token", 'UTF8')), 'hex');--> statement-breakpoint
UPDATE "client_sessions" SET "token" = encode(sha256(convert_to("token", 'UTF8')), 'hex');--> statement-breakpoint
-- Limpeza: magic links usados/expirados e sessões expiradas não servem mais.
DELETE FROM "client_magic_links" WHERE "used_at" IS NOT NULL OR "expires_at" < now();--> statement-breakpoint
DELETE FROM "client_sessions" WHERE "expires_at" < now();
