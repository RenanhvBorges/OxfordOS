import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

// Não lança erro aqui se DATABASE_URL faltar: este módulo é importado por
// toda a árvore de rotas, inclusive durante `next build` (build-time),
// quando os secrets de runtime podem ainda não estar disponíveis no host.
// O driver `postgres.js` é preguiçoso — só abre a conexão TCP na primeira
// query — então a ausência da variável só falha (com erro claro) quando o
// banco for de fato usado, nunca no import/build.
const connectionString = process.env.DATABASE_URL;

// Reutiliza a conexão em hot-reload de desenvolvimento
const globalForDb = globalThis as unknown as {
  client: ReturnType<typeof postgres> | undefined;
};

const client =
  globalForDb.client ??
  (connectionString ? postgres(connectionString) : postgres());
if (process.env.NODE_ENV !== "production") globalForDb.client = client;

export const db = drizzle(client, { schema });
export { schema };
