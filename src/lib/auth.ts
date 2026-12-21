import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "@/db";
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
  database: drizzleAdapter(db, {
    provider: "pg",
    usePlural: true,
    schema: {
      users: schema.users,
      sessions: schema.sessions,
      accounts: schema.accounts,
      verifications: schema.verifications,
      rateLimits: schema.rateLimits,
    },
  }),
  emailAndPassword: {
    enabled: true,
    // Sem auto-cadastro: contas nascem só pelo aceite de convite.
    disableSignUp: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 dias
    updateAge: 60 * 60 * 24, // renova a cada 1 dia de uso
  },
  // Rate limit no banco (na Vercel, memória não é compartilhada entre
  // instâncias). Ativo só em produção (padrão do Better Auth).
  rateLimit: {
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      // Força bruta de senha: 10 tentativas por IP a cada 15 minutos.
      "/sign-in/email": { window: 15 * 60, max: 10 },
    },
  },
  advanced: {
    ipAddress: {
      // A Vercel sobrescreve estes cabeçalhos com o IP real do visitante.
      ipAddressHeaders: ["x-forwarded-for", "x-real-ip"],
    },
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
