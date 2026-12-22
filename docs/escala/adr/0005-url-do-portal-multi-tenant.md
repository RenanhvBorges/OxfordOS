# ADR-0005 — URL do portal do cliente multi-tenant

- **Status**: proposto · Domínio próprio/white-label completo: **fora do escopo**
- **Contexto**: [00-diagnostico R13](../00-diagnostico.md). Hoje: `/portal/login`, `/portal/entrar/[token]` (link permanente), cookie `oxford_client_session`, sessões em `client_sessions`.

## Decisão

1. **Caminho com slug**: `/portal/<slug-da-org>/…` (login, entrar, páginas). O slug identifica a org antes da sessão existir (tela de login com marca da agência).
2. **Rotas legadas continuam funcionando** para sempre na Oxford: `/portal/entrar/[token]` resolve o token por função de sistema (`lib/db/system.ts`), descobre a org e redireciona para `/portal/<slug>/…`. Nenhum link já enviado a clientes quebra.
3. **Sessão do cliente** guarda `organization_id`; toda página do portal confere slug da URL = org da sessão (senão, 404).
4. Cookie mantém o nome atual (trocar derrubaria sessões); é host-only e o domínio é um só.
5. Slug é imutável após criação na Fase 2–6 (renomear exigiria redirecionamentos); edição de slug fica para depois.

## Alternativas

| Opção | Por que não agora |
|---|---|
| Subdomínio `<slug>.app…` | exige DNS curinga, certificado curinga e cookies por subdomínio; mais configuração para o dono, ganho só estético |
| Domínio próprio por agência | white-label: fora do escopo |
| Sem slug (token resolve tudo) | tela de login não saberia a marca; ruim para autoatendimento |

## Consequências

- `src/proxy.ts` passa a liberar `/portal/[slug]/login` e `/portal/[slug]/entrar`.
- Isolamento Interno × Cliente continua igual (sessões e cookies separados).

## Fontes

- Next.js 16 (docs locais): `node_modules/next/dist/docs/01-app/` — rotas dinâmicas e `proxy.ts` (ler antes de implementar, regra do AGENTS.md).
