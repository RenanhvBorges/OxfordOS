# Implantação de uma agência

Modelo: **um código, uma instância por agência**. Cada agência tem o próprio
projeto na Vercel e o próprio banco no Neon. Nada de fork: toda agência roda
o mesmo código da `main`; o que muda entre elas fica no banco (nome, cargos,
permissões, clientes) e nas variáveis de ambiente.

Por que assim: isolamento total de dados entre agências (bom para LGPD e para
vender), sem coluna de tenant no banco e sem risco de uma agência ver dados de
outra por bug de filtro.

---

## Checklist de nova agência (≈30 min)

### 1. Banco (Neon)
1. Crie um **projeto Neon** só para a agência (região mais próxima do Brasil disponível).
2. Copie as duas URLs: a com pooler (`DATABASE_URL`) e a direta (`DATABASE_URL_UNPOOLED`).
3. Confirme o **histórico de restauração (PITR)** do plano e anote quantos dias ele cobre.

### 2. Projeto na Vercel
1. Crie o projeto apontando para o mesmo repositório, nome `oxfordos-<agencia>`.
2. Região das Functions: **São Paulo (gru1)**.
3. Plano **Pro** (o Hobby proíbe uso comercial).
4. Variáveis de ambiente (Production):

| Variável | Valor |
|---|---|
| `DATABASE_URL` / `DATABASE_URL_UNPOOLED` | URLs do Neon da agência |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 48` (único por agência) |
| `ENCRYPTION_KEY` | `openssl rand -base64 48` (único por agência, **≥ 32 caracteres**) |
| `APP_URL`, `BETTER_AUTH_URL`, `NEXT_PUBLIC_APP_URL` | `https://<domínio da agência>` |
| `AGENCY_SLUG` | identificador curto, ex: `agenciax` (aparece nos logs/alertas) |
| `ERROR_WEBHOOK_URL` | opcional: webhook do Slack/Discord da Oxford para alertas de erro |
| Google/Meta Ads | ver README ("Dados reais de anúncios") |

> **Nunca reutilize** `BETTER_AUTH_SECRET` ou `ENCRYPTION_KEY` entre agências.
> Guarde-os no cofre de senhas da Oxford: sem a `ENCRYPTION_KEY`, as
> credenciais de anúncios cifradas no banco não podem ser lidas.

### 3. Preview (deploys de teste)
O build **só migra o banco em produção**. Para os Previews:
- **Recomendado:** ative na integração Neon ↔ Vercel a criação de um *branch de banco por Preview* e defina `PREVIEW_DATABASE_ISOLATED=true` apenas no ambiente Preview.
- Sem isso, **não** exponha `DATABASE_URL` de produção ao Preview: um deploy de teste leria e gravaria dados reais da agência.

### 4. Inicializar o banco
Na sua máquina, com um `.env` temporário apontando para o banco da agência:

```bash
npm run agency:setup -- --agencia "Agência X" \
  --admin-nome "Fulana" --admin-email fulana@agenciax.com
```

O script aplica as migrações, semeia cargos e permissões padrão, grava o nome
da agência e cria o primeiro admin com **senha provisória mostrada uma vez**.
Entregue a senha por um canal seguro e peça para trocar em **Minha conta**.
Pode rodar de novo quando quiser: não duplica nada nem sobrescreve
customizações. Apague o `.env` temporário ao terminar.

### 5. Domínio e verificação
1. Configure o domínio na Vercel (ex: `os.agenciax.com.br`).
2. Faça um deploy de produção e entre com o admin.
3. Confira em **Administração → Agência** o nome exibido.
4. Ajuste as permissões de cada cargo em **Administração → Cargos e permissões**.

---

## Atualizar todas as agências

Um merge na `main` dispara o deploy de produção de **todos** os projetos
ligados ao repositório. Cada deploy migra o próprio banco antes de publicar;
se a migração falhar, aquele deploy falha e a versão anterior continua no ar.

Boas práticas:
- Teste antes em uma instância de homologação (a da própria Oxford serve).
- Migrações devem ser **aditivas** (criar coluna/tabela). Remover ou renomear
  em duas etapas: o código para de usar e, num deploy seguinte, a coluna sai.

## Rotação de chaves

- **ENCRYPTION_KEY**: coloque a atual em `ENCRYPTION_KEY_PREVIOUS`, gere a nova em `ENCRYPTION_KEY`, faça o deploy, reconecte as integrações (Meta/Google) para regravar com a chave nova e então remova a anterior.
- **BETTER_AUTH_SECRET**: trocar encerra todas as sessões (todos precisam entrar de novo).

## Incidentes

- Erros do servidor aparecem nos logs da Vercel como JSON com `"event":"server_error"`, com a agência (`AGENCY_SLUG`) e o `digest` que o usuário vê na tela.
- Com `ERROR_WEBHOOK_URL`, cada erro gera um alerta no Slack/Discord.
- Restauração de banco: pelo PITR do Neon (crie um branch no ponto anterior ao problema e aponte a Vercel para ele).
