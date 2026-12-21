# ADR-0004 — Cifra de credenciais com versão de chave

- **Status**: proposto
- **Contexto**: [00-diagnostico R6, R7](../00-diagnostico.md). Hoje `src/lib/crypto.ts`: AES-256-GCM, chave = `scrypt(ENCRYPTION_KEY || BETTER_AUTH_SECRET, "oxfordos-cred-salt")`, formato `iv:tag:ct` sem versão.

## Decisão

1. **Formato novo**: `v<N>:iv:tag:ct`. Leitura aceita o formato antigo (sem prefixo) como **v0** = chave atual derivada como hoje.
2. **Chaves por versão** em env: `ENCRYPTION_KEYS` (ex.: lista `versão=valor`) + `ENCRYPTION_KEY_CURRENT`. Valores são gerados e cadastrados pelo dono; nunca no repositório.
3. **Fim do fallback para `BETTER_AUTH_SECRET`** em chaves novas (v1+). v0 mantém o comportamento para não quebrar o que já está cifrado.
4. **AAD (dados autenticados)** = `organization_id` + tabela + coluna: um texto cifrado copiado para outra org não decifra.
5. **Rotação**: job (Fase 4) recifra em lote de vN para a versão atual; a chave antiga só sai do env quando a contagem de registros nela for zero.
6. **Falha de decifragem = erro explícito**, nunca fallback para credencial de env (corrige R6). Fallback para env só no **modo legado Oxford** (org Oxford, flag ligada).

## Por que não KMS agora

KMS (AWS/GCP) adiciona conta, custo e latência; para o volume atual a chave em env da Vercel com versão resolve a rotação. Reavaliar na Fase 7 (envelope encryption).

## Consequências

- Migração dos dados é preguiçosa (recifrar ao ler/gravar) + job de rotação; sem big-bang.
- Testes unitários cobrem: v0 legível, v1 cifra/decifra, AAD errado falha, chave ausente falha fechado.

## Fontes

- Node.js `crypto` (AES-GCM, `setAAD`): https://nodejs.org/api/crypto.html
- NIST SP 800-38D (GCM; IV de 96 bits único por chave): https://csrc.nist.gov/pubs/sp/800/38/d/final
