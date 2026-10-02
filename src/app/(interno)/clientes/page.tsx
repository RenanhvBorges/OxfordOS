import { redirect } from "next/navigation";
import { getCurrentUser, can } from "@/lib/session";
import { listClients, listActiveUsers } from "@/lib/queries";
import { visibleClientIdsFor } from "@/lib/scope";
import { ClientesClient } from "./clientes-client";

export default async function ClientesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // Só quem pode ver clientes acessa este módulo.
  if (!can(user, "clientes.ver")) {
    return (
      <div>
        <h1 className="text-2xl font-semibold">Clientes</h1>
        <p className="mt-2 text-sm text-ink-500">
          Você não tem permissão para ver os clientes.
        </p>
      </div>
    );
  }

  const [allClients, pms, visibleIds] = await Promise.all([
    listClients(),
    listActiveUsers(),
    visibleClientIdsFor(user),
  ]);

  // Escopo por cargo: PM vê os seus; admin/COO/CS veem todos.
  const clients =
    visibleIds === "all"
      ? allClients
      : allClients.filter((c) => visibleIds.includes(c.id));

  return (
    <ClientesClient
      clients={clients.map((c) => ({
        id: c.id,
        name: c.name,
        company: c.company,
        contactName: c.contactName,
        contactEmail: c.contactEmail,
        contactPhone: c.contactPhone,
        isActive: c.isActive,
        pmId: c.pmId,
        pmName: c.pmName,
      }))}
      pms={pms}
      canCreate={can(user, "clientes.criar")}
      canEdit={can(user, "clientes.editar")}
      canDelete={can(user, "clientes.excluir")}
    />
  );
}
