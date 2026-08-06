import { createAuthClient } from "better-auth/react";

// Sem baseURL fixa: o client roda no navegador e deve sempre chamar a
// própria origem da página (evita descompasso quando a Vercel muda a URL
// do preview/deploy — ver src/lib/app-url.ts para o lado servidor).
export const authClient = createAuthClient();

export const { signIn, signOut, useSession } = authClient;
