"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Label } from "@/components/ui";
import type { DocFull, DocSummary, DocVersionDTO } from "@/lib/agents/document-service";
import {
  deleteDocumentAction,
  discardDraftAction,
  publishDraftAction,
  restoreVersionAction,
  saveDirectivesAction,
  saveDocumentAction,
  viewVersionAction,
} from "./actions";

type Msg = { ok: boolean; text: string } | null;
type Directive = { content: string; version: number; by: string } | null;

const textareaCls =
  "w-full rounded-lg border border-ink-200 bg-white px-3 py-2 font-mono text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

const fmt = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });

export function DocumentosClient({
  clientId,
  canEdit,
  docs,
  selected,
  versions,
  directives,
  draft,
}: {
  clientId: string;
  canEdit: boolean;
  docs: DocSummary[];
  selected: DocFull | null;
  versions: DocVersionDTO[];
  directives: Directive;
  draft: Directive;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [newPath, setNewPath] = useState("");
  const [dirText, setDirText] = useState(directives?.content ?? "");
  const [preview, setPreview] = useState<{ version: number; content: string } | null>(null);

  function run(fn: () => Promise<{ ok: boolean; error?: string; message?: string }>, after?: () => void) {
    setMsg(null);
    startTransition(async () => {
      const res = await fn();
      setMsg({ ok: res.ok, text: res.ok ? (res.message ?? "Feito.") : (res.error ?? "Erro.") });
      if (res.ok) {
        after?.();
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-4">
      {msg && <p className={`text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}

      <Card className="space-y-3 p-4">
        <h2 className="font-medium text-ink-900">Diretrizes estratégicas</h2>
        <p className="text-xs text-ink-500">
          O que é bom ou ruim para este cliente (CPA, metas de vendas, quando pausar um criativo...). Os agentes leem só
          a versão publicada e podem propor um rascunho; quem publica é você.
        </p>
        {draft && (
          <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/5 p-3">
            <p className="text-sm font-medium text-ink-800">
              Rascunho proposto por {draft.by}
            </p>
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap text-sm text-ink-800">{draft.content}</pre>
            {canEdit && (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={pending}
                  onClick={() =>
                    confirm("Publicar este rascunho como as diretrizes oficiais? Os agentes passam a usá-las.") &&
                    run(() => publishDraftAction(clientId), () => setDirText(draft.content))
                  }
                >
                  Publicar rascunho
                </Button>
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => discardDraftAction(clientId))}>
                  Descartar
                </Button>
              </div>
            )}
          </div>
        )}
        <textarea
          rows={10}
          value={dirText}
          onChange={(e) => setDirText(e.target.value)}
          readOnly={!canEdit}
          maxLength={100000}
          className={textareaCls}
          placeholder="Ainda não há diretrizes publicadas."
        />
        {canEdit && (
          <div className="flex items-center gap-3">
            <Button
              size="sm"
              disabled={pending}
              onClick={() => run(() => saveDirectivesAction({ clientId, content: dirText, expectedVersion: directives?.version ?? null }))}
            >
              Publicar diretrizes
            </Button>
            {directives && (
              <span className="text-xs text-ink-500">
                v{directives.version} · por {directives.by}
              </span>
            )}
          </div>
        )}
      </Card>

      <div className="grid gap-4 md:grid-cols-[16rem_1fr]">
        <Card className="space-y-2 p-3">
          <h2 className="font-medium text-ink-900">Documentos</h2>
          {docs.length === 0 && <p className="text-sm text-ink-500">Nenhum documento ainda.</p>}
          <ul className="space-y-1">
            {docs.map((d) => (
              <li key={d.id}>
                <Link
                  href={`/clientes/${clientId}/documentos?doc=${encodeURIComponent(d.path)}`}
                  className={`block rounded px-2 py-1 text-sm ${selected?.path === d.path ? "bg-ink-800 text-white" : "text-ink-700 hover:bg-ink-100"}`}
                >
                  <span className="break-all">{d.path}</span>
                  <span className="block text-xs opacity-70">
                    v{d.version} · {d.updatedByName}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {canEdit && (
            <form
              className="space-y-1 border-t border-ink-100 pt-2"
              onSubmit={(e) => {
                e.preventDefault();
                const path = newPath.trim().toLowerCase();
                if (!path) return;
                run(() => saveDocumentAction({ clientId, path, content: "", expectedVersion: 0 }), () => {
                  setNewPath("");
                  router.push(`/clientes/${clientId}/documentos?doc=${encodeURIComponent(path)}`);
                });
              }}
            >
              <Label htmlFor="newPath">Novo documento</Label>
              <Input id="newPath" value={newPath} onChange={(e) => setNewPath(e.target.value)} placeholder="ex: relatorios/semana.md" />
              <Button size="sm" type="submit" disabled={pending || !newPath.trim()}>
                Criar
              </Button>
            </form>
          )}
        </Card>

        <Card className="space-y-3 p-4">
          {!selected ? (
            <p className="text-sm text-ink-500">Escolha um documento na lista.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="break-all font-medium text-ink-900">{selected.path}</h2>
                <span className="text-xs text-ink-500">
                  v{selected.version} · {selected.updatedByName} · {fmt(selected.updatedAt)}
                </span>
              </div>
              <DocEditor
                key={`${selected.path}:${selected.version}`}
                selected={selected}
                canEdit={canEdit}
                pending={pending}
                onSave={(content) =>
                  run(() => saveDocumentAction({ clientId, path: selected.path, content, expectedVersion: selected.version }))
                }
                onDelete={() =>
                  confirm(`Excluir ${selected.path} e todo o histórico?`) &&
                  run(() => deleteDocumentAction(clientId, selected.path), () => router.push(`/clientes/${clientId}/documentos`))
                }
              />
              <details className="text-sm">
                <summary className="cursor-pointer text-ink-700">Histórico ({versions.length})</summary>
                <ul className="mt-2 space-y-1">
                  {versions.map((v) => (
                    <li key={v.version} className="flex flex-wrap items-center gap-2">
                      <span className="text-ink-700">
                        v{v.version} · {v.authorName} · {fmt(v.createdAt)} · {v.size} caracteres
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() =>
                          startTransition(async () => {
                            const r = await viewVersionAction(clientId, selected.path, v.version);
                            if (r.ok && r.content !== undefined) setPreview({ version: v.version, content: r.content });
                            else setMsg({ ok: false, text: r.error ?? "Erro." });
                          })
                        }
                      >
                        Ver
                      </Button>
                      {canEdit && v.version !== selected.version && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={pending}
                          onClick={() => run(() => restoreVersionAction(clientId, selected.path, v.version))}
                        >
                          Restaurar
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
                {preview && (
                  <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded bg-ink-50 p-2 text-xs text-ink-800">
                    {`v${preview.version}\n\n${preview.content}`}
                  </pre>
                )}
              </details>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

/** Editor de um documento. O `key` do pai o recria a cada documento/versão, então o estado nunca fica velho. */
function DocEditor({
  selected,
  canEdit,
  pending,
  onSave,
  onDelete,
}: {
  selected: DocFull;
  canEdit: boolean;
  pending: boolean;
  onSave: (content: string) => void;
  onDelete: () => void;
}) {
  const [text, setText] = useState(selected.content);
  return (
    <>
      <textarea
        rows={16}
        value={text}
        onChange={(e) => setText(e.target.value)}
        readOnly={!canEdit}
        maxLength={100000}
        className={textareaCls}
      />
      {canEdit && (
        <div className="flex gap-2">
          <Button size="sm" disabled={pending || text === selected.content} onClick={() => onSave(text)}>
            Salvar
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={onDelete}>
            Excluir
          </Button>
        </div>
      )}
    </>
  );
}
