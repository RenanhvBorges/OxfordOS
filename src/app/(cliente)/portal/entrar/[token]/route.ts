import { NextRequest, NextResponse } from "next/server";
import { consumeMagicLink } from "@/lib/client-auth";

// Route Handler: consome o magic link e cria a sessão (cookies só podem ser
// escritos em Route Handler / Server Action, nunca no render de uma página).
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const res = await consumeMagicLink(token);
  const dest = res.ok ? "/portal" : "/portal/login?erro=link";
  // Redireciona no mesmo domínio em que o link foi aberto.
  return NextResponse.redirect(new URL(dest, req.url));
}
