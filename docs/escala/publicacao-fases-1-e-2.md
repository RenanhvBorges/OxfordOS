# Roteiro de publicação — Fases 1 e 2

> Leva a pilha de PRs para produção em **7 etapas**, uma por vez, sem parar a Oxford.
> Vale no lugar da ordem "um sub-PR por deploy" e dos ensaios separados de `fase-2-multi-tenancy.md`.
> Ensaiado localmente em 22/12/2026. O que ainda depende do Neon ou da Vercel está marcado **a confirmar**.

## Como cada etapa funciona

1. **Claude** atualiza o PR da etapa com o `main`, espera o CI ficar verde e avisa.
2. **Dono** responde "publicar etapa N". Sem isso, nada é mesclado.
3. **Claude** faz o merge, acompanha o deploy e confere erros nos logs.
4. **Dono** faz a [conferência de 2 minutos](#conferência-de-2-minutos).
5. Só depois do tempo de observação vem a próxima etapa.

| Etapa | O que entra | PRs | Muda o banco? | Observar antes da próxima |
|---|---|---|---|---|
| 0 | Preparação (sem deploy) | — | Não | — |
| 1 | Fases 0 e 1: documentação, testes, CI, logs, migração só em produção | [23](https://github.com/RenanhvBorges/OxfordOS/pull/23), [25](https://github.com/RenanhvBorges/OxfordOS/pull/25) | Não | 1 dia |
| 2 | 2a: organizações e `organization_id` | [26](https://github.com/RenanhvBorges/OxfordOS/pull/26) | Sim (0024–0026) | 1 dia |
| 3 | 2b: código passa a trabalhar por organização | [27](https://github.com/RenanhvBorges/OxfordOS/pull/27) a [32](https://github.com/RenanhvBorges/OxfordOS/pull/32), num deploy só | Sim (0027) | 2 a 3 dias (maior mudança de código) |
| 4 | 2c + 2d: RLS e papel restrito, ainda sem efeito | [33](https://github.com/RenanhvBorges/OxfordOS/pull/33), [34](https://github.com/RenanhvBorges/OxfordOS/pull/34) | Sim (0028–0029) | 1 dia |
| 5 | Ligar o isolamento: variável `APP_DATABASE_URL` | nenhum | Não (só senha e login do papel) | 2 dias |
| 6 | 2e: o banco deixa de assumir a Oxford | [35](https://github.com/RenanhvBorges/OxfordOS/pull/35) | Sim (0030–0031) | 2 dias |
| 7 | 2f: filiação como fonte de acesso | [36](https://github.com/RenanhvBorges/OxfordOS/pull/36) | Sim (0032–0033) | — |

São cerca de duas semanas com folga. Os tempos são sugestão; a **ordem** não é.

### Por que esta divisão

- **Não dá para publicar tudo de uma vez.** A migração roda no início do build e o código novo só entra cerca de 1 minuto depois (medido no deploy do PR 37). Nesse minuto, o código antigo usa o banco novo. O código de hoje sobre o banco da 2e falhou em 9 de 13 checagens: não cria cliente nem tarefa, e o portal não abre.
- **2e e 2f não podem ir juntas.** O código anterior à 2e não consegue salvar as conexões da Meta, do Google e da Shopify no banco da 2f (erro `42P10`).
- **2b1 a 2b6 podem ir juntas**, e 2c com 2d também: o código da etapa anterior funciona no banco delas (testado).

## Etapa 0 — Preparação

- [ ] **Congelar o `main`.** Nenhum outro PR entra até a etapa 7. Correção urgente pode entrar, mas o Claude precisa saber antes de seguir.
- [ ] **Não mesclar o [PR 22](https://github.com/RenanhvBorges/OxfordOS/pull/22).** Ele usa os números 0024 e 0025, os mesmos da 2a, e segue outro modelo (um banco por agência). Se entrar depois da pilha, as migrações dele são **puladas sem aviso** e o build ainda diz que deu certo (reproduzido). O que for útil dele deve virar um PR novo depois da etapa 7.
- [ ] **Não mesclar os PRs [4](https://github.com/RenanhvBorges/OxfordOS/pull/4) e [15](https://github.com/RenanhvBorges/OxfordOS/pull/15).** O conteúdo do 15 já está no `main`. O 4 é de outubro e está 23 commits atrás. Sugestão: fechar os dois.
- [ ] **Vercel → Settings → Billing: anotar o plano.** No Hobby, só dá para voltar para o deploy **imediatamente** anterior; no Pro, para qualquer um.
- [ ] **Neon → anotar o plano.** O histórico para restaurar o banco é de 6 horas no Free. No Launch, o padrão é 1 dia e o máximo, 7. Se for Launch, ajustar para 7.
- [ ] **Não criar `MIGRATE_ON_PREVIEW`** na Vercel durante a publicação: um preview ligado ao banco de produção migraria a produção.
- [ ] **Rodar o ensaio** abaixo, de preferência no dia da etapa 2.

### Ensaio com os dados reais (5 minutos, sem terminal)

O arquivo [`ensaio-fase-2.sql`](ensaio-fase-2.sql) aplica as 10 migrações, confere o resultado e **se desfaz sozinho**: é um comando só, que termina em erro de propósito, e o PostgreSQL desfaz por inteiro um comando que termina em erro.

1. Neon Console → **Branches** → *Create branch* a partir da produção. Nome: `ensaio-fase-2`.
2. **SQL Editor** → selecione a branch `ensaio-fase-2`.
3. Cole o arquivo inteiro e clique em **Run**. Use o Run comum, não o *Explain* nem o *Analyze*.
4. Leia a mensagem (ela sempre aparece como erro):
   - `ENSAIO OK - NADA FOI GRAVADO …` → confira se os números batem com os "esperado" e mande a mensagem ao Claude. Ela não tem senha nem dado de cliente.
   - `ENSAIO FALHOU em …` → **pare a publicação** e mande a mensagem.
5. Apague a branch.

O ensaio também confirma o que hoje é hipótese: se o papel do Neon pode criar o `oxfordos_app`, se ele é o dono das tabelas e quanto tempo as tabelas ficam travadas.

Referência local: com 850 mil linhas e o app gravando ao mesmo tempo, a maior espera foi de 175 ms (na 2a). O tempo no Neon é **a confirmar** no ensaio.

## Etapa 1 — Fases 0 e 1

Ajustes que o ensaio mostrou necessários e que o Claude faz no PR 25 antes do merge:

- **Teste que quebraria no CI.** Depois do PR 37, `session.ts` importa `next/navigation`, que não carrega nos testes fora do Next. Solução: os testes usam a versão de servidor desse módulo, como o próprio Next faz. O código do app não muda.
- **Fontes no repositório** (hoje só na 2f). O build da etapa 3 falhou no ensaio porque o download das fontes do Google falhou. Como a migração roda antes do build, uma falha dessas deixaria o banco à frente do código. Adiantar o commit tira esse risco de todas as etapas.

Rollback: voltar o deploy. O banco não muda.

## Etapa 2 — 2a

- [ ] Ensaio com `ENSAIO OK`.
- [ ] **Cópia de segurança**: logo antes do merge, Neon → *Create branch* a partir da produção, nome `antes-fase-2`. Guardar até a etapa 7. É o último recurso: voltar para ela perde o que foi gravado depois.
- [ ] Horário de pouco uso.

No log do build deve aparecer `✓ Migrações aplicadas`. Rollback: voltar o deploy; o código da etapa 1 funciona no banco da 2a.

## Etapa 3 — 2b

Entra pelo PR 32, que já contém os PRs 27 a 31. Depois do merge, o Claude fecha esses cinco com um comentário apontando para o 32.

Além da conferência padrão, use um pouco mais o sistema neste dia: chamados, onboarding, chat, dashboard de um cliente e agentes.

Nos logs não deve aparecer `operação sem organização no contexto` (não apareceu no ensaio). Se aparecer, o app continua funcionando, mas o caminho precisa ser corrigido **antes da etapa 6**.

## Etapa 4 — 2c + 2d

Nada muda para quem usa: o app ainda conecta como dono, e o RLS não se aplica ao dono.

## Etapa 5 — Ligar o isolamento

Passo a passo em `fase-2-multi-tenancy.md`, "Runbook da 2d", parte **B**. A parte A (ensaio com terminal) é opcional, porque o teste em preview da parte B cobre a mesma dúvida.

- **A senha nunca vai para chat, PR ou commit.** Só para o gerenciador de senhas e para a Vercel.
- `DATABASE_URL` e `DATABASE_URL_UNPOOLED` **não mudam**: as migrações precisam delas.
- Depois de criar a variável, é preciso um **Redeploy**.
- O log deve mostrar `App conectado com papel restrito (RLS ativo)`.

Rollback: apagar `APP_DATABASE_URL` e fazer Redeploy.

## Etapa 6 — 2e

Pré-requisito: a etapa 3 sem o aviso `operação sem organização no contexto`.

Depois do deploy, procurar nos logs os códigos `23502` e `42501`: indicam gravação sem organização. **A partir daqui, não voltar para antes da etapa 3.**

## Etapa 7 — 2f

Só com a etapa 6 no ar. Conferir também: convidar alguém, aceitar o convite, trocar o cargo e desativar. **A partir daqui, voltar só para a etapa 6.**

Com ela no ar e estável, a Fase 2 termina: apagar a branch `antes-fase-2` e descongelar o `main`. A segunda agência ainda depende das pendências listadas em `fase-2-multi-tenancy.md`.

## Conferência de 2 minutos

- [ ] Entrar com o seu usuário.
- [ ] Abrir a tela inicial, um cliente e uma tarefa.
- [ ] Criar uma tarefa de teste e apagar.
- [ ] Abrir o link do portal de um contato.
- [ ] Abrir Administração → Integrações: as conexões continuam lá.

## Se algo der errado

| Situação | O que fazer |
|---|---|
| O build falhou | O site segue na versão anterior, que funciona com o banco novo (testado). Mande o erro ao Claude; em geral, basta refazer o deploy. |
| O site quebrou depois do deploy | Vercel → Deployments → **Instant Rollback** para o anterior. Leva segundos e não mexe no banco. |
| Fez rollback e quer publicar de novo | Depois de um rollback, os próximos merges **não vão ao ar sozinhos**. Ao corrigir, use **Promote** no deploy novo; isso religa a publicação automática. |
| Dados errados ou apagados | Pare e avise o Claude antes de restaurar. Restaurar no Neon sobrescreve o banco inteiro. |

### Até onde dá para voltar o código

Testado no navegador, com o app compilado de cada etapa: login, 23 telas, cliente, tarefa, chat, conexões, sincronização de exemplo, convite, desativação, portal, chamado e crons.

| Banco na etapa | Código que funciona | Código que quebra |
|---|---|---|
| 2 (2a) | 1 e 2 | — |
| 3 (2b) | 2 e 3 | — |
| 4 e 5 (2c/2d) | o de hoje, 2, 3 e 4 | — |
| 6 (2e) | 3, 4 e 6 | **hoje e 2** (não gravam) |
| 7 (2f) | 6 e 7 | **3 e 4** (não salvam conexões das plataformas) |

A tabela lista só as combinações testadas. Se o Instant Rollback mantém as variáveis de quando o deploy foi feito: **a confirmar** (afeta só a etapa 5; apagar a variável e refazer o deploy resolve sem depender disso).

## Verificado no ensaio local

- Cada etapa, já com o PR 37 e com o ajuste dos testes: lint, tipos, build, testes de unidade e de integração (de 10 na etapa 1 a 96 na etapa 7), sem falhas. Da etapa 4 em diante, a integração rodou também com o papel restrito.
- Publicar em etapas ou de uma vez leva ao **mesmo** esquema de banco (comparação dos dois dumps).
- `ensaio-fase-2.sql`: não altera o banco (dump igual antes e depois). Funciona com dono comum, sem superusuário, e com o papel `oxfordos_app` ainda inexistente. Uma falha provocada é apontada com o nome da migração.

**Não verificado:** nada foi executado no Neon nem na Vercel, e nenhuma API real (Meta, Google, Shopify, IA) foi chamada. O PostgreSQL do ensaio foi o 16; a versão de produção aparece na mensagem do ensaio.

## Notas técnicas (para o Claude)

- **Conflitos reais com o PR 37** (dois): em `admin/integracoes/page.tsx`, a partir da 2b, fica a versão da pilha com `const admin = await requireAdminPage()`; em `lib/session.ts`, na 2f, fica a versão da pilha com o filtro de inativo do `getCurrentUser`.
- **Conflitos falsos do squash**: depois de cada merge, a branch seguinte acusa de 1 a 27 conflitos. Se a árvore do `main` for **idêntica** à da etapa mesclada (`git diff` vazio), use `git merge -s ours origin/main` na branch seguinte e confira que a árvore não mudou. Se não for idêntica, algo entrou no `main`: resolva à mão. Por isso o congelamento.
- Trocar a base do PR para `main` antes de mesclar e usar o `sha` esperado no merge.

## Fontes

- Vercel: [Instant Rollback](https://vercel.com/docs/instant-rollback), [rollback por plano](https://vercel.com/docs/deployments/rollback-production-deployment), [variáveis de ambiente](https://vercel.com/docs/environment-variables/managing-environment-variables) (lidas pela busca oficial de documentação da Vercel).
- Neon (arquivos do repositório `neondatabase/website`, em `content/docs`): `introduction/branching.md`, `postgres/backup-restore/history-window.md`, `postgres/backup-restore/branch-restore.md`, `get-started/query-with-neon-sql-editor.md`.
- Drizzle: `drizzle-orm/pg-core/dialect.js`, função `migrate` (compara só a data da última migração aplicada).
