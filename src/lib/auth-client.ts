import { createAuthClient } from "better-auth/react";

// baseURL absoluta explícita, montada com a origem real da página no
// navegador (window.location.origin). Sem isso, o better-auth resolve o
// default em build-time no servidor (página /login é estática), onde
// detecta process.env.VERCEL_URL — a URL única daquele build — em vez da
// URL que a pessoa está de fato visitando (alias/preview da Vercel). Isso
// mandava o fetch pra origem errada, bloqueado por CORS.
//
// Um caminho relativo ("/api/auth") não resolve: a validação interna exige
// URL absoluta com protocolo e falha nesse caso, caindo de volta no mesmo
// detector de VERCEL_URL problemático. Por isso montamos sempre uma URL
// absoluta — só que com a origem certa, lida em runtime no navegador.
export const authClient = createAuthClient({
  baseURL:
    typeof window !== "undefined"
      ? window.location.origin
      : "http://localhost:3000",
});

export const { signIn, signOut, useSession } = authClient;
