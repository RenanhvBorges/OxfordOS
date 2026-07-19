import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { SideNav, type NavItem } from "@/components/nav";
import { LogoutButton } from "@/components/logout-button";
import { Badge } from "@/components/ui";

export default async function InternoLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();

  // Sessão ausente ou colaborador desativado → login.
  if (!user) redirect("/login");
  if (!user.isActive) redirect("/login");

  const items: NavItem[] = [
    { href: "/", label: "Minhas Tarefas" },
    { href: "/clientes", label: "Clientes" },
  ];
  if (user.isAdmin) {
    items.push({ href: "/admin", label: "Administração" });
  }

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 flex-col border-r border-slate-200 bg-white p-4">
        <div className="mb-6 flex items-center gap-2 px-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">
            O
          </div>
          <span className="font-semibold">OxfordOS</span>
        </div>
        <SideNav items={items} />
        <div className="mt-auto border-t border-slate-200 pt-4">
          <div className="mb-2 px-2">
            <p className="truncate text-sm font-medium text-slate-800">
              {user.name}
            </p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
            {user.isAdmin && (
              <Badge color="brand" className="mt-1">
                Admin
              </Badge>
            )}
          </div>
          <LogoutButton />
        </div>
      </aside>
      <main className="flex-1 overflow-auto">
        <div className="mx-auto max-w-5xl p-8">{children}</div>
      </main>
    </div>
  );
}
