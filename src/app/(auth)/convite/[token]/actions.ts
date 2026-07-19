"use server";

import { acceptInvitation } from "@/lib/invitations";

export async function acceptInviteAction(
  token: string,
  password: string,
): Promise<{ ok: boolean; error?: string }> {
  if (password.length < 8) {
    return { ok: false, error: "A senha deve ter ao menos 8 caracteres." };
  }
  const result = await acceptInvitation({ token, password });
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true };
}
