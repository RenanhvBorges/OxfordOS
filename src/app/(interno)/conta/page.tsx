import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { ChangePasswordForm } from "./change-password-form";

export default async function ContaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-xs text-ink-400">Minha conta</p>
        <h1 className="mt-1 font-display text-4xl text-ink-950">{user.name}</h1>
        <p className="mt-1 text-sm text-ink-500">{user.email}</p>
      </div>
      <ChangePasswordForm />
    </div>
  );
}
