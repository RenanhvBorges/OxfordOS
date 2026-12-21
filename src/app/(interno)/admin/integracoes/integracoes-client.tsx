"use client";

import { useState, useTransition } from "react";
import { Button, Card, Badge, Input } from "@/components/ui";
import { fmtRelative } from "@/lib/format";
import { PlatformLogo } from "@/components/platform-logo";
import type { AdAccount } from "@/lib/ads/types";
import {
  saveMetaTokenAction,
  disconnectPlatformAction,
  listGoogleManagersAction,
  setGoogleMccAction,
  testPlatformAction,
  syncAllAction,
  saveShopifyAppAction,
  removeShopifyAppAction,
} from "./actions";

interface PlatformState {
  connected: boolean;
  viaEnv: boolean;
  label: string | null;
  updatedAt: string | null;
}

const GOOGLE_STATUS: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: "Google Ads conectado." },
  negado: { ok: false, text: "A autorização foi cancelada no Google." },
  estado: { ok: false, text: "Sessão de conexão expirada. Tente de novo." },
  env: {
    ok: false,
    text: "Faltam variáveis de ambiente do Google Ads no servidor (veja abaixo).",
  },
  erro: { ok: false, text: "Não foi possível concluir a conexão com o Google." },
};

type Msg = { ok: boolean; text: string } | null;

interface ShopifyState extends PlatformState {
  redirectUrl: string;
  webhookUrl: string;
  appUrl: string;
  scopes: string;
}

export function IntegracoesClient({
  sampleMode,
  meta,
  google,
  googleStatus,
  googleCallbackUrl,
  shopify,
}: {
  sampleMode: boolean;
  meta: PlatformState;
  google: PlatformState & { missingEnv: string[] };
  googleStatus: string | null;
  googleCallbackUrl: string;
  shopify: ShopifyState;
}) {
  const [pending, startTransition] = useTransition();
  const [metaMsg, setMetaMsg] = useState<Msg>(null);
  const [googleMsg, setGoogleMsg] = useState<Msg>(
    googleStatus ? (GOOGLE_STATUS[googleStatus] ?? null) : null,
  );
  const [syncMsg, setSyncMsg] = useState<Msg>(null);
  const [shopifyMsg, setShopifyMsg] = useState<Msg>(null);
  const [managers, setManagers] = useState<AdAccount[] | null>(null);
  const [mccId, setMccId] = useState("");

  function run(
    action: () => Promise<{ ok: boolean; error?: string; message?: string }>,
    setMsg: (m: Msg) => void,
  ) {
    setMsg(null);
    startTransition(async () => {
      const res = await action();
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
    });
  }

  function saveMeta(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const token = String(new FormData(form).get("token") ?? "");
    setMetaMsg(null);
    startTransition(async () => {
      const res = await saveMetaTokenAction(token);
      setMetaMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) form.reset();
    });
  }

  function saveShopify(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setShopifyMsg(null);
    startTransition(async () => {
      const res = await saveShopifyAppAction(
        String(data.get("clientId") ?? ""),
        String(data.get("clientSecret") ?? ""),
      );
      setShopifyMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) form.reset();
    });
  }

  function loadManagers() {
    setGoogleMsg(null);
    startTransition(async () => {
      const res = await listGoogleManagersAction();
      if (!res.ok) setGoogleMsg({ ok: false, text: res.error ?? "" });
      else {
        setManagers(res.accounts ?? []);
        if ((res.accounts ?? []).length === 0) {
          setGoogleMsg({
            ok: false,
            text: "Nenhum MCC encontrado para esta conta Google. Digite o ID manualmente.",
          });
        }
      }
    });
  }

  function disconnect(platform: string, setMsg: (m: Msg) => void) {
    if (!confirm("Remover a conexão? Os dashboards deixam de ser atualizados.")) return;
    run(() => disconnectPlatformAction(platform), setMsg);
  }

  return (
    <div className="space-y-6">
      {sampleMode && (
        <div className="rounded-lg bg-warning-bg px-4 py-3 text-sm text-warning">
          O servidor está em <strong>ADS_MODE=sample</strong>: os dashboards
          mostram dados de exemplo. Remova essa variável na Vercel para usar
          os dados reais.
        </div>
      )}

      {/* ---------------- Meta ---------------- */}
      <Card className="p-6">
        <div className="mb-1 flex items-center gap-2">
          <PlatformLogo platform="meta_ads" size={22} />
          <h2 className="text-lg font-semibold text-ink-900">Meta Ads</h2>
          <Badge color={meta.connected ? "green" : "slate"}>
            {meta.connected ? "Conectada" : "Não conectada"}
          </Badge>
        </div>
        {meta.connected && (
          <p className="mb-3 text-sm text-ink-500">
            {meta.viaEnv
              ? "Usando o token da variável META_ACCESS_TOKEN."
              : `${meta.label ?? "Token salvo"}${meta.updatedAt ? ` · atualizado ${fmtRelative(meta.updatedAt)}` : ""}`}
          </p>
        )}
        <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-ink-600">
          <li>
            No Business Manager da agência: Configurações do negócio → Usuários
            → <strong>Usuários do sistema</strong> → Adicionar (função Admin).
          </li>
          <li>
            Em “Atribuir ativos”, dê acesso às contas de anúncios dos clientes
            (ou a todas).
          </li>
          <li>
            “Gerar novo token” → escolha o app da agência, validade{" "}
            <strong>Nunca</strong> e a permissão <strong>ads_read</strong>.
          </li>
          <li>Cole o token abaixo.</li>
        </ol>
        <form onSubmit={saveMeta} className="flex gap-2">
          <Input
            name="token"
            type="password"
            placeholder={meta.connected ? "Colar novo token para substituir" : "Token do Usuário do Sistema"}
            autoComplete="off"
          />
          <Button type="submit" disabled={pending}>
            {pending ? "Validando…" : "Salvar"}
          </Button>
        </form>
        {meta.connected && (
          <div className="mt-3 flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => run(() => testPlatformAction("meta_ads"), setMetaMsg)}
            >
              Testar conexão
            </Button>
            {!meta.viaEnv && (
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => disconnect("meta_ads", setMetaMsg)}
              >
                Desconectar
              </Button>
            )}
          </div>
        )}
        {metaMsg && (
          <p className={`mt-3 text-sm ${metaMsg.ok ? "text-success" : "text-danger"}`}>
            {metaMsg.text}
          </p>
        )}
      </Card>

      {/* ---------------- Google ---------------- */}
      <Card className="p-6">
        <div className="mb-1 flex items-center gap-2">
          <PlatformLogo platform="google_ads" size={22} />
          <h2 className="text-lg font-semibold text-ink-900">Google Ads</h2>
          <Badge color={google.connected ? "green" : "slate"}>
            {google.connected ? "Conectado" : "Não conectado"}
          </Badge>
        </div>
        {google.connected && (
          <p className="mb-3 text-sm text-ink-500">
            {google.viaEnv
              ? "Usando o refresh token da variável GOOGLE_ADS_REFRESH_TOKEN."
              : `${google.label ?? "Conectado — defina o MCC abaixo"}${google.updatedAt ? ` · atualizado ${fmtRelative(google.updatedAt)}` : ""}`}
          </p>
        )}

        {google.missingEnv.length > 0 ? (
          <div className="rounded-lg bg-warning-bg px-4 py-3 text-sm text-warning">
            Configure na Vercel (Settings → Environment Variables) e faça um
            novo deploy: <strong>{google.missingEnv.join(", ")}</strong>. O
            developer token fica no Centro de API da conta MCC; o Client ID e o
            Secret vêm de um cliente OAuth do tipo “Aplicativo da Web” no Google
            Cloud, com o redirecionamento{" "}
            <code className="break-all">{googleCallbackUrl}</code>
            .
          </div>
        ) : (
          <>
            <p className="mb-3 text-sm text-ink-600">
              Entre com a conta Google que administra o <strong>MCC</strong> da
              agência. As contas dos clientes precisam estar vinculadas a esse
              MCC. O cliente OAuth no Google Cloud deve ter o redirecionamento{" "}
              <code className="break-all">{googleCallbackUrl}</code>.
            </p>
            <div className="flex flex-wrap gap-2">
              <a href="/api/integracoes/google/conectar">
                <Button type="button">
                  {google.connected ? "Reconectar Google Ads" : "Conectar Google Ads"}
                </Button>
              </a>
              {google.connected && (
                <>
                  <Button
                    variant="secondary"
                    disabled={pending}
                    onClick={() => run(() => testPlatformAction("google_ads"), setGoogleMsg)}
                  >
                    Testar conexão
                  </Button>
                  {!google.viaEnv && (
                    <>
                      <Button variant="secondary" disabled={pending} onClick={loadManagers}>
                        Escolher MCC
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={pending}
                        onClick={() => disconnect("google_ads", setGoogleMsg)}
                      >
                        Desconectar
                      </Button>
                    </>
                  )}
                </>
              )}
            </div>
            {managers && (
              <form
                className="mt-3 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = managers.find((m) => m.id === mccId)?.name ?? "";
                  run(() => setGoogleMccAction(mccId, name), setGoogleMsg);
                }}
              >
                {managers.length > 0 ? (
                  <select
                    value={mccId}
                    onChange={(e) => setMccId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm"
                  >
                    <option value="">Escolha o MCC…</option>
                    {managers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.id})
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    value={mccId}
                    onChange={(e) => setMccId(e.target.value)}
                    placeholder="ID do MCC (ex: 123-456-7890)"
                  />
                )}
                <Button type="submit" disabled={pending || !mccId}>
                  Definir
                </Button>
              </form>
            )}
          </>
        )}
        {googleMsg && (
          <p className={`mt-3 text-sm ${googleMsg.ok ? "text-success" : "text-danger"}`}>
            {googleMsg.text}
          </p>
        )}
      </Card>

      {/* ---------------- Shopify ---------------- */}
      <Card className="p-6">
        <div className="mb-1 flex items-center gap-2">
          <PlatformLogo platform="shopify" size={22} />
          <h2 className="text-lg font-semibold text-ink-900">Shopify (vendas)</h2>
          <Badge color={shopify.connected ? "green" : "slate"}>
            {shopify.connected ? "App configurado" : "Não configurado"}
          </Badge>
        </div>
        {shopify.connected && (
          <p className="mb-3 text-sm text-ink-500">
            {shopify.viaEnv
              ? "Usando as variáveis SHOPIFY_API_KEY / SHOPIFY_API_SECRET."
              : `${shopify.label ?? "Credenciais salvas"}${shopify.updatedAt ? ` · atualizado ${fmtRelative(shopify.updatedAt)}` : ""}`}
          </p>
        )}
        <p className="mb-3 text-sm text-ink-600">
          Cadastre aqui o Client ID e o Client Secret do app do OxfordOS no
          Partner Dashboard da Shopify. Depois, conecte a loja de cada cliente
          na página do cliente (Integrações). O secret fica cifrado e nunca é
          exibido de novo.
        </p>
        <div className="mb-4 space-y-1 rounded-lg bg-ink-50 px-4 py-3 text-xs text-ink-600">
          <p className="font-medium text-ink-700">Configure no app da Shopify:</p>
          <p>
            App URL: <code className="break-all">{shopify.appUrl}</code>
          </p>
          <p>
            URL de redirecionamento permitida:{" "}
            <code className="break-all">{shopify.redirectUrl}</code>
          </p>
          <p>
            Escopo de acesso: <code>{shopify.scopes}</code>
          </p>
          <p>
            Webhooks de conformidade (<code>customers/data_request</code>,{" "}
            <code>customers/redact</code>, <code>shop/redact</code>) → URL:{" "}
            <code className="break-all">{shopify.webhookUrl}</code>
          </p>
        </div>
        <form onSubmit={saveShopify} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <Input name="clientId" placeholder="Client ID" autoComplete="off" />
          <Input
            name="clientSecret"
            type="password"
            placeholder={shopify.connected ? "Novo Client Secret (substitui)" : "Client Secret"}
            autoComplete="off"
          />
          <Button type="submit" disabled={pending}>
            {pending ? "Salvando…" : "Salvar"}
          </Button>
        </form>
        {shopify.connected && !shopify.viaEnv && (
          <div className="mt-3">
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                if (!confirm("Remover as credenciais do app? As lojas conectadas deixam de ser atualizadas.")) return;
                run(removeShopifyAppAction, setShopifyMsg);
              }}
            >
              Remover credenciais
            </Button>
          </div>
        )}
        {shopifyMsg && (
          <p className={`mt-3 text-sm ${shopifyMsg.ok ? "text-success" : "text-danger"}`}>
            {shopifyMsg.text}
          </p>
        )}
      </Card>

      {/* ---------------- Sync ---------------- */}
      <Card className="p-6">
        <h2 className="mb-1 text-lg font-semibold text-ink-900">Coleta de dados</h2>
        <p className="mb-3 text-sm text-ink-600">
          A coleta é manual: use o botão abaixo para atualizar todos os
          clientes, ou “Sincronizar” na página de um cliente (Integrações de
          anúncios). Os dashboards mostram sempre a última coleta, com a hora
          em que foi feita.
        </p>
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() => run(syncAllAction, setSyncMsg)}
        >
          {pending ? "Sincronizando…" : "Sincronizar todos os clientes agora"}
        </Button>
        {syncMsg && (
          <p className={`mt-3 text-sm ${syncMsg.ok ? "text-success" : "text-danger"}`}>
            {syncMsg.text}
          </p>
        )}
      </Card>
    </div>
  );
}
