import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { DB_LEGADO } from "./eslint.db-legado.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Multi-tenant (Fase 2): o app acessa o banco só por `withTenant`
  // (lib/db/tenant.ts) ou `systemDb` (lib/db/system.ts). Exceções: a própria
  // camada de banco, scripts de src/db e a lista de legado em refatoração.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/db/**", "src/db/**", ...DB_LEGADO],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/db",
              importNames: ["db"],
              message:
                "Use withTenant (@/lib/db/tenant) ou systemDb (@/lib/db/system). Ver docs/escala/fase-2-multi-tenancy.md.",
            },
          ],
        },
      ],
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
