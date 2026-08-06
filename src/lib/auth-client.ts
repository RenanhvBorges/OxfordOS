import { createAuthClient } from "better-auth/react";

// baseURL relativa fixa: em página estática, o valor default do better-auth
// é resolvido em build-time no servidor, onde ele detecta
// process.env.VERCEL_URL (a URL única daquele build) — não a URL que a
// pessoa está de fato visitando (alias/preview). Isso manda o fetch pra
// origem errada e o navegador bloqueia por CORS.
//
// Um caminho relativo puro ("/api/auth") resolve isso no navegador, mas
// quebra a renderização estática no servidor (que exige URL absoluta com
// protocolo). Como a pré-renderização no servidor nunca de fato dispara um
// fetch (só gera o HTML inicial — o clique só existe depois da hidratação
// no navegador), o valor usado no servidor é só um placeholder inofensivo.
export const authClient = createAuthClient({
  baseURL:
    typeof window !== "undefined" ? "/api/auth" : "http://localhost/api/auth",
});

export const { signIn, signOut, useSession } = authClient;
