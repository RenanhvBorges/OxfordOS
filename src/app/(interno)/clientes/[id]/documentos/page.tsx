import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { withTenant } from "@/lib/db/tenant";
import { clients } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { agentsEnabled } from "@/lib/agents/access";
import { can, getCurrentUser } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import { isUuid } from "@/lib/agents/meta";
import { DIRECTIVES_DRAFT_PATH, DIRECTIVES_PATH, checkDocPath, isReservedPath } from "@/lib/agents/doc-paths";
import { getDocument, listDocuments, listVersions } from "@/lib/agents/document-service";
import { DocumentosClient } from "./documentos-client";

export default async function DocumentosPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ doc?: string }>;
}) {
  const [{ id }, { doc }] = await Promise.all([params, searchParams]);
  if (!agentsEnabled() || !isUuid(id)) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user, "clientes.ver")) redirect("/");
  if (!(await canAccessClient(user, id))) redirect("/clientes");
  const orgId = user.organizationId;
  const [client] = await withTenant(orgId, (tx) =>
    tx
      .select({ name: clients.name })
      .from(clients)
      .where(and(eq(clients.id, id), eq(clients.organizationId, orgId)))
      .limit(1),
  );
  if (!client) notFound();

  const all = await listDocuments(id);
  const docs = all.filter((d) => !isReservedPath(d.path));
  const checked = doc ? checkDocPath(doc) : null;
  const selectedPath = checked?.ok && !isReservedPath(checked.path) ? checked.path : null;
  const [selected, versions, directives, draft] = await Promise.all([
    selectedPath ? getDocument(id, selectedPath) : null,
    selectedPath ? listVersions(id, selectedPath) : [],
    getDocument(id, DIRECTIVES_PATH),
    getDocument(id, DIRECTIVES_DRAFT_PATH),
  ]);

  return (
    <div className="space-y-4">
      <div>
        <Link href={`/clientes/${id}`} className="text-sm text-brand-600 hover:underline">
          ← {client.name}
        </Link>
        <h1 className="mt-1 text-xl font-semibold text-ink-900">Documentos e diretrizes</h1>
        <p className="text-sm text-ink-500">
          Quadro compartilhado entre a equipe e os agentes vinculados a este cliente. Cada gravação gera uma versão.
        </p>
      </div>
      <DocumentosClient
        clientId={id}
        canEdit={can(user, "clientes.editar")}
        docs={docs}
        selected={selected}
        versions={versions}
        directives={directives ? { content: directives.content, version: directives.version, by: directives.updatedByName } : null}
        draft={draft ? { content: draft.content, version: draft.version, by: draft.updatedByName } : null}
      />
    </div>
  );
}
