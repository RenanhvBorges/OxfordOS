import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { systemDb } from "./db/system";
import * as schema from "@/db/schema";
import { getAppUrl, getTrustedOrigins } from "./app-url";

/**
 * Better Auth — autenticação do Modo Interno (colaboradores).
 *
 * Fluxo e-mail/senha. O cadastro público está DESABILITADO: colaboradores
 * só entram por convite emitido pelo Admin (seção 6.1 do PRD). O aceite do
 * convite cria a conta via API server-side (ver src/lib/invitations.ts).
 */
export const auth = betterAuth({
  // Tabelas do Better Auth são globais (GLOBAL_TABLES): acesso de sistema.
  database: drizzleAdapter(systemDb, {
    provider: "pg",
    usePlural: true,
    schema: {
      users: schema.users,
      sessions: schema.sessions,
      accounts: schema.accounts,
      verifications: schema.verifications,
    },
  }),
  emailAndPassword: {
    enabled: true,
    // Sem auto-cadastro: contas nascem só pelo aceite de convite.
    disableSignUp: true,
    minPasswordLength: 8,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 dias
    updateAge: 60 * 60 * 24, // renova a cada 1 dia de uso
  },
  advanced: {
    database: {
      // Deixa o Postgres gerar os UUIDs (colunas com defaultRandom()).
      generateId: false,
    },
  },
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL ?? getAppUrl(),
  trustedOrigins: getTrustedOrigins(),
});

export type Session = typeof auth.$Infer.Session;
