"use server";

import { acceptInvitation } from "@/lib/invitations";

export async function acceptInviteAction(
  token: string,
  password: string,
): Promise<{ ok: boolean; error?: string }> {
  if (password.length < 10 || password.length > 128) {
    return { ok: false, error: "A senha deve ter entre 10 e 128 caracteres." };
  }
  const result = await acceptInvitation({ token, password });
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true };
}
