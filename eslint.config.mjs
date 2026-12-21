import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { DB_LEGADO } from "./eslint.db-legado.mjs";

const MSG =
  "Use withTenant (@/lib/db/tenant). Acesso sem organização só por systemDb, em arquivo listado em DB_SISTEMA. Ver docs/escala/fase-2-multi-tenancy.md.";
// Bloqueia QUALQUER import de "@/db" (nomeado, namespace ou `import()`); o
// schema continua liberado por "@/db/schema".
const DB_CRU = { name: "@/db", message: MSG };
// Caminhos relativos ou com /index que apontam para o mesmo módulo.
const DB_CRU_PATTERN = { regex: "(^|/)db(/index(\\.ts)?)?$", message: MSG };
// `import("@/db")` dinâmico não é pego por no-restricted-imports.
const DB_DINAMICO = {
  selector: "ImportExpression[source.value=/(^|\\/)db(\\/index(\\.ts)?)?$/]",
  message: MSG,
};
// Admin e ativo são da filiação (organization_members), por organização, desde a
// 2f; em `users` sobrou só a cópia para rollback. Escrever a cópia
// (`syncLegacyFlags`) não passa por `users.isAdmin`, então nada precisa de exceção.
const FLAG_LEGADA = {
  selector: "MemberExpression[object.name='users'][property.name=/^(isAdmin|isActive)$/]",
  message: "Admin/ativo são da filiação: use organizationMembers (lib/org-members.ts) ou as condições de lib/queries.ts.",
};
const DB_SISTEMA_PATH = {
  name: "@/lib/db/system",
  message: "systemDb só em arquivos de DB_SISTEMA (eslint.config.mjs): auth, tokens, filiação, crons.",
};
// Arquivos autorizados a usar systemDb (acesso sem organização).
// Desde a 2c (RLS), systemDb só toca tabelas globais; token e domínio de
// tabela da organização passam pelas buscas de sistema (orgOf…/shopifyShopOwners,
// funções SECURITY DEFINER), que só dizem a organização.
const DB_SISTEMA = [
  "src/lib/org-members.ts",
  // Token do link e da sessão do portal (só as buscas de sistema).
  "src/lib/client-auth.ts",
  // Tabelas globais do Better Auth (users, sessions, accounts) e filiação.
  "src/lib/auth.ts",
  "src/lib/users.ts",
  // Token do convite (só a busca de sistema).
  "src/lib/invitations.ts",
  // Loja Shopify por domínio (OAuth e webhooks chegam sem organização; só a busca de sistema).
  "src/lib/shopify/store.ts",
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Multi-tenant (Fase 2): o app acessa o banco só por `withTenant`
  // (lib/db/tenant.ts) ou, nos poucos casos de sistema, `systemDb`
  // (lib/db/system.ts). Exceções: a própria camada de banco, scripts de
  // src/db, os arquivos de sistema e a lista de legado em refatoração.
  // Defesa em profundidade: o RLS (2c) é a segunda camada, que vale quando o
  // app conectar como `oxfordos_app` (2d).
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/db/**", "src/db/**", ...DB_SISTEMA, ...DB_LEGADO],
    rules: {
      "no-restricted-imports": ["error", { paths: [DB_CRU, DB_SISTEMA_PATH], patterns: [DB_CRU_PATTERN] }],
      "no-restricted-syntax": ["error", DB_DINAMICO, FLAG_LEGADA],
    },
  },
  // Arquivos de sistema: podem usar `systemDb`, mas não o `db` cru.
  {
    files: DB_SISTEMA,
    rules: {
      "no-restricted-imports": ["error", { paths: [DB_CRU], patterns: [DB_CRU_PATTERN] }],
      "no-restricted-syntax": ["error", DB_DINAMICO, FLAG_LEGADA],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
