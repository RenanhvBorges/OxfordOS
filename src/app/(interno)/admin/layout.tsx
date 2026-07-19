import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { SideNav, type NavItem } from "@/components/nav";

// Guard: só admins acessam /admin/*.
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user?.isAdmin) redirect("/");

  const items: NavItem[] = [
    { href: "/admin/usuarios", label: "Colaboradores" },
    { href: "/admin/cargos", label: "Cargos e permissões" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Administração</h1>
        <p className="text-sm text-slate-500">
          Gestão de colaboradores, cargos e clientes da Oxford.
        </p>
      </div>
      <div className="flex gap-8">
        <div className="w-48 shrink-0">
          <SideNav items={items} />
        </div>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
