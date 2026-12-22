// No servidor, o Next troca `next/navigation` pela versão "react-server"
// (next/dist/build/create-compiler-aliases.js). Fora do Next essa troca não
// acontece, e importar `lib/session.ts` num teste quebra. Aqui fazemos a mesma troca.
import { registerHooks } from "node:module";

registerHooks({
  resolve: (id, contexto, proximo) =>
    proximo(id === "next/navigation" ? "next/dist/api/navigation.react-server.js" : id, contexto),
});
