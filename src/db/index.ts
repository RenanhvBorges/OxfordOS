import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { appDatabaseUrl } from "./connection-urls";

// Não lança erro aqui se DATABASE_URL faltar: este módulo é importado por
// toda a árvore de rotas, inclusive durante `next build` (build-time),
// quando os secrets de runtime podem ainda não estar disponíveis no host.
// O driver `postgres.js` é preguiçoso — só abre a conexão TCP na primeira
// query — então a ausência da variável só falha (com erro claro) quando o
// banco for de fato usado, nunca no import/build.
//
// Fase 2d: o app conecta com APP_DATABASE_URL (papel restrito, sujeito ao RLS)
// quando ela existe; senão, DATABASE_URL (papel dono). Ver ./connection-urls.ts.
const connectionString = appDatabaseUrl(process.env);

// Reutiliza a conexão em hot-reload de desenvolvimento
const globalForDb = globalThis as unknown as {
  client: ReturnType<typeof postgres> | undefined;
};

// `prepare: false`: exigido por conexões via pooler (PgBouncer em modo
// transação, ex. Neon "-pooler") — prepared statements no nível de
// protocolo não funcionam de forma confiável quando a conexão física é
// reciclada entre requisições. Sem isso, queries podem travar sem erro
// visível em vez de falhar rápido.
const client =
  globalForDb.client ??
  (connectionString
    ? postgres(connectionString, { prepare: false })
    : postgres({ prepare: false }));
if (process.env.NODE_ENV !== "production") globalForDb.client = client;

export const db = drizzle(client, { schema });
export { schema };
