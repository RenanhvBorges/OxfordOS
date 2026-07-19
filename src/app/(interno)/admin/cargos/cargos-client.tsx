"use client";

import { useMemo, useState, useTransition } from "react";
import { Button, Card, Badge } from "@/components/ui";
import { updateRolePermissionsAction } from "./actions";

interface PermissionOpt {
  id: string;
  key: string;
  module: string;
  description: string;
}
interface RoleData {
  id: string;
  name: string;
  description: string | null;
  sector: string;
  permissionIds: string[];
}

const MODULE_LABELS: Record<string, string> = {
  tarefas: "Tarefas",
  clientes: "Clientes",
  entregaveis: "Entregáveis / Aprovações",
  performance: "Performance",
  head: "Head (auditoria e suporte)",
  gestao: "Gestão (dashboards)",
};

export function CargosClient({
  roles,
  permissions,
}: {
  roles: RoleData[];
  permissions: PermissionOpt[];
}) {
  const [selectedRoleId, setSelectedRoleId] = useState(roles[0]?.id ?? "");
  const selectedRole = roles.find((r) => r.id === selectedRoleId);

  return (
    <div className="flex gap-6">
      <div className="w-56 shrink-0 space-y-1">
        {roles.map((r) => (
          <button
            key={r.id}
            onClick={() => setSelectedRoleId(r.id)}
            className={`block w-full rounded-lg px-3 py-2 text-left text-sm transition-colors ${
              r.id === selectedRoleId
                ? "bg-brand-50 font-medium text-brand-700"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            {r.name}
          </button>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        {selectedRole && (
          <RoleEditor
            key={selectedRole.id}
            role={selectedRole}
            permissions={permissions}
          />
        )}
      </div>
    </div>
  );
}

function RoleEditor({
  role,
  permissions,
}: {
  role: RoleData;
  permissions: PermissionOpt[];
}) {
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(role.permissionIds),
  );
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const grouped = useMemo(() => {
    const map = new Map<string, PermissionOpt[]>();
    for (const p of permissions) {
      const arr = map.get(p.module) ?? [];
      arr.push(p);
      map.set(p.module, arr);
    }
    return [...map.entries()];
  }, [permissions]);

  const dirty = useMemo(() => {
    const orig = new Set(role.permissionIds);
    if (orig.size !== selected.size) return true;
    for (const id of selected) if (!orig.has(id)) return true;
    return false;
  }, [selected, role.permissionIds]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
    setMsg(null);
  }

  function save() {
    startTransition(async () => {
      const res = await updateRolePermissionsAction(role.id, [...selected]);
      setMsg({
        ok: res.ok,
        text: res.ok ? "Permissões salvas." : res.error ?? "Falha ao salvar.",
      });
    });
  }

  return (
    <Card className="p-6">
      <div className="mb-4">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold">{role.name}</h2>
          <Badge color="slate">{role.sector}</Badge>
        </div>
        {role.description && (
          <p className="mt-1 text-sm text-slate-500">{role.description}</p>
        )}
      </div>

      <div className="space-y-5">
        {grouped.map(([mod, perms]) => (
          <div key={mod}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
              {MODULE_LABELS[mod] ?? mod}
            </h3>
            <div className="space-y-1">
              {perms.map((p) => (
                <label
                  key={p.id}
                  className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(p.id)}
                    onChange={() => toggle(p.id)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300"
                  />
                  <span className="text-sm text-slate-700">{p.description}</span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6 flex items-center gap-3 border-t border-slate-100 pt-4">
        <Button onClick={save} disabled={!dirty || pending}>
          {pending ? "Salvando…" : "Salvar permissões"}
        </Button>
        {msg && (
          <span
            className={`text-sm ${
              msg.ok ? "text-green-700" : "text-red-700"
            }`}
          >
            {msg.text}
          </span>
        )}
      </div>
    </Card>
  );
}
