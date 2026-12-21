"use client";

import { useState, useTransition } from "react";
import { Button, Input, Card, Badge } from "@/components/ui";
import { fmtRelative } from "@/lib/format";
import { PlatformLogo } from "@/components/platform-logo";
import {
  saveIntegrationAction,
  syncIntegrationAction,
  removeIntegrationAction,
  listAdAccountsAction,
} from "./integration-actions";
import type { AdAccount } from "@/lib/ads/types";

interface Integration {
  id: string;
  platform: string;
  externalAccountId: string;
  status: string;
  hasCredential: boolean;
  lastError: string | null;
  lastSyncedAt: string | null;
}

const PLATFORMS = [
  { key: "meta_ads", label: "Meta Ads", hint: "ID da conta (act_...)" },
  { key: "google_ads", label: "Google Ads", hint: "Customer ID (só dígitos)" },
];

const SHOPIFY_STATUS: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: "Loja Shopify conectada e vendas coletadas." },
  ok_sem_dados: {
    ok: true,
    text: "Loja conectada, mas a primeira coleta falhou — use “Sincronizar” e veja o erro.",
  },
  negado: { ok: false, text: "A autorização foi cancelada na Shopify." },
  estado: { ok: false, text: "Sessão de conexão expirada ou inválida. Tente de novo." },
  env: {
    ok: false,
    text: "O app da Shopify ainda não foi configurado (Administração → Integrações).",
  },
  loja: { ok: false, text: "Domínio da loja inválido. Use algo como minha-loja.myshopify.com." },
  em_uso: { ok: false, text: "Esta loja já está conectada a outro cliente." },
  escopo: { ok: false, text: "A loja não concedeu a permissão de leitura de pedidos." },
  permissao: { ok: false, text: "Sem permissão para gerenciar integrações." },
  erro: { ok: false, text: "Não foi possível concluir a conexão com a Shopify." },
};

const selectCls =
  "h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

const STATUS_META: Record<string, { label: string; color: "green" | "amber" | "red" }> = {
  ativa: { label: "Ativa", color: "green" },
  pausada: { label: "Pausada", color: "amber" },
  erro: { label: "Erro", color: "red" },
};

export function IntegrationsPanel({
  clientId,
  integrations,
  canManage,
  shopifyStatus = null,
}: {
  clientId: string;
  integrations: Integration[];
  canManage: boolean;
  shopifyStatus?: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(
    shopifyStatus ? (SHOPIFY_STATUS[shopifyStatus] ?? null) : null,
  );
  const [shopDomain, setShopDomain] = useState("");
  const hasShopify = integrations.some((i) => i.platform === "shopify");

  function connectShopify(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!shopDomain.trim()) return;
    window.location.href = `/api/integracoes/shopify/conectar?clientId=${encodeURIComponent(
      clientId,
    )}&shop=${encodeURIComponent(shopDomain.trim())}`;
  }
  const [platform, setPlatform] = useState(PLATFORMS[0].key);
  const [accounts, setAccounts] = useState<AdAccount[] | null>(null);
  const [accountId, setAccountId] = useState("");
  const [loadingAccounts, setLoadingAccounts] = useState(false);

  async function loadAccounts(p: string) {
    setAccounts(null);
    setAccountId("");
    setLoadingAccounts(true);
    const res = await listAdAccountsAction(p);
    setLoadingAccounts(false);
    if (res.ok) setAccounts(res.accounts ?? []);
    else setMsg({ ok: false, text: res.error ?? "" });
  }

  function openForm() {
    setMsg(null);
    setOpen(true);
    void loadAccounts(platform);
  }

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMsg(null);
    const form = new FormData(e.currentTarget);
    const el = e.currentTarget;
    startTransition(async () => {
      const res = await saveIntegrationAction(clientId, form);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) {
        el.reset();
        setAccountId("");
        setOpen(false);
      }
    });
  }

  function sync(id: string) {
    setMsg(null);
    startTransition(async () => {
      const res = await syncIntegrationAction(id, clientId);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
    });
  }

  function remove(id: string) {
    if (!confirm("Remover esta integração? Os dados coletados deixam de aparecer.")) return;
    startTransition(async () => {
      await removeIntegrationAction(id, clientId);
    });
  }

  return (
    <Card className="p-6">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-700">
          Integrações ({integrations.length})
        </h2>
        {canManage && !open && (
          <Button size="sm" variant="secondary" onClick={openForm}>
            Conectar conta
          </Button>
        )}
      </div>
      <p className="mb-3 text-xs text-ink-400">
        Somente leitura: o app lê as métricas, nunca altera as campanhas. As
        credenciais ficam cifradas. Um cliente pode ter várias contas da mesma
        plataforma: os números delas são somados no dashboard.
      </p>

      {integrations.length > 0 && (
        <ul className="mb-3 divide-y divide-ink-100">
          {integrations.map((i) => {
            const plat =
              i.platform === "shopify"
                ? { label: "Shopify (vendas)" }
                : PLATFORMS.find((p) => p.key === i.platform);
            const st = STATUS_META[i.status] ?? STATUS_META.ativa;
            return (
              <li key={i.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <PlatformLogo platform={i.platform} size={16} />
                    <span className="text-sm font-medium text-ink-800">
                      {plat?.label ?? i.platform}
                    </span>
                    <Badge color={st.color}>{st.label}</Badge>
                    {i.hasCredential && (
                      <Badge color="slate">token próprio</Badge>
                    )}
                  </div>
                  <p className="truncate text-xs text-ink-500">
                    {i.externalAccountId}
                    {i.lastSyncedAt
                      ? ` · sync ${fmtRelative(i.lastSyncedAt)}`
                      : " · nunca sincronizado"}
                  </p>
                  {i.lastError && (
                    <p className="truncate text-xs text-danger">{i.lastError}</p>
                  )}
                </div>
                {canManage && (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => sync(i.id)}
                      disabled={pending}
                    >
                      Sincronizar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => remove(i.id)}
                      disabled={pending}
                    >
                      Remover
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canManage && !hasShopify && (
        <form
          onSubmit={connectShopify}
          className="mb-3 space-y-2 border-t border-ink-100 pt-3"
        >
          <p className="flex items-start gap-2 text-xs text-ink-500">
            <PlatformLogo platform="shopify" size={16} className="mt-0.5 shrink-0" />
            <span>Loja Shopify (vendas): informe o domínio da loja e autorize o app.
            Para cruzar vendas com campanhas, os anúncios precisam enviar
            utm_campaign com o ID da campanha.</span>
          </p>
          <div className="flex gap-2">
            <Input
              value={shopDomain}
              onChange={(e) => setShopDomain(e.target.value)}
              placeholder="minha-loja.myshopify.com"
            />
            <Button type="submit" size="sm" variant="secondary" disabled={!shopDomain.trim()}>
              Conectar Shopify
            </Button>
          </div>
        </form>
      )}

      {open && canManage && (
        <form onSubmit={save} className="space-y-2 border-t border-ink-100 pt-3">
          <select
            name="platform"
            value={platform}
            onChange={(e) => {
              setPlatform(e.target.value);
              setMsg(null);
              void loadAccounts(e.target.value);
            }}
            className={selectCls}
          >
            {PLATFORMS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>

          {loadingAccounts ? (
            <p className="text-xs text-ink-400">Buscando contas de anúncios…</p>
          ) : accounts && accounts.length > 0 ? (
            <select
              value={accounts.some((a) => a.id === accountId) ? accountId : ""}
              onChange={(e) => setAccountId(e.target.value)}
              className={selectCls}
            >
              <option value="">Escolha a conta de anúncios do cliente…</option>
              {accounts
                .filter(
                  (a) =>
                    !integrations.some(
                      (i) => i.platform === platform && i.externalAccountId === a.id,
                    ),
                )
                .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.id}){a.currency ? ` · ${a.currency}` : ""}
                </option>
              ))}
            </select>
          ) : null}

          <Input
            name="externalAccountId"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            placeholder={PLATFORMS.find((p) => p.key === platform)?.hint}
            required
          />

          <details className="text-xs text-ink-500">
            <summary className="cursor-pointer select-none">
              Avançado: credencial própria desta conta
            </summary>
            <p className="my-2">
              Só use se a conta não estiver no Business Manager / MCC da agência.
              Em branco, usa a conexão da agência (ou mantém a já salva).
            </p>
            <Input
              name="credential"
              type="password"
              placeholder={
                platform === "meta_ads"
                  ? "Token de acesso (ads_read)"
                  : "Refresh token OAuth"
              }
            />
          </details>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Conectando…" : "Salvar e coletar"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {msg && (
        <p className={`mt-2 text-sm ${msg.ok ? "text-success" : "text-danger"}`}>
          {msg.text}
        </p>
      )}
    </Card>
  );
}
