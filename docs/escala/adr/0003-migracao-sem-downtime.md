# ADR-0003 — Migração de dados da Oxford sem downtime

- **Status**: proposto · **Regra**: produção não pode parar; expandir → migrar → contrair
- **Contexto**: [00-diagnostico R1, R2, R8](../00-diagnostico.md)

## Decisão

### Pré-condição (Fase 1)
Migração **deixa de rodar no build de preview**. Só o deploy de produção migra; previews usam branch do Neon criada pela integração (ou nenhum migrate). Sem isso, qualquer PR desta missão poderia alterar produção.

### Passo a passo (Fase 2)

1. **Expandir — organização**: criar `organizations`, `organization_members` etc. e inserir a org Oxford com **UUID fixo** conhecido no código (`OXFORD_ORG_ID`). Copiar `users.is_admin/is_active` para `organization_members`.
2. **Expandir — colunas**, tabela a tabela:
   ```sql
   ALTER TABLE tasks ADD COLUMN organization_id uuid NOT NULL DEFAULT '<OXFORD_ORG_ID>';
   ```
   No PostgreSQL ≥ 11, `ADD COLUMN` com `DEFAULT` não volátil **não reescreve a tabela** e preenche as linhas existentes sem `UPDATE` → não dispara os triggers de imutabilidade de `approval_log` e `agent_action_log`, e é rápido mesmo em tabelas grandes. O código antigo continua inserindo sem informar a coluna e recebe a Oxford pelo default.
3. **FK**: `ADD CONSTRAINT … FOREIGN KEY (organization_id) REFERENCES organizations(id) NOT VALID`, depois `VALIDATE CONSTRAINT` (validação sem bloquear escrita pesada).
4. **Índices**: `CREATE INDEX CONCURRENTLY` não roda dentro de transação; o migrador do drizzle roda cada arquivo em transação **[a confirmar]** → para tabelas pequenas (todas hoje, volume da Oxford) índice normal; registrar tamanho das tabelas antes.
5. **Código**: deploy do código com `withTenant` (ainda conectando como dono → RLS ainda não morde). Unicidades novas (`roles(organization_id,key)`, `platform_credentials(organization_id, platform)`).
6. **Ligar RLS**: migração com `ENABLE` + `FORCE` + políticas + papel `oxfordos_app` (NOLOGIN). Ainda sem efeito prático enquanto o app usa o dono.
7. **Trocar a conexão**: operador ativa login do `oxfordos_app` e troca `DATABASE_URL` na Vercel (redeploy). **Este é o momento de risco** → feito com flag/janela de baixo uso e rollback = voltar a variável.
8. **Contrair**: trocar o default de `organization_id` de `<OXFORD_ORG_ID>` para `nullif(current_setting('app.org_id', true), '')::uuid` (insert sem contexto falha) — só depois de verificar que nenhum insert depende do default. Remover uso de `users.is_admin/is_active` (colunas apagadas só na Fase 7).

### Ensaio obrigatório
Cada migração da Fase 2 é ensaiada antes numa **branch do Neon criada a partir de produção** (cópia instantânea): aplicar, rodar testes de isolamento e o app apontando para a branch. Branches filhas herdam papéis e senhas do pai.

## Rollback

| Passo | Como voltar |
|---|---|
| 1–3 | colunas/tabelas novas são aditivas; o código antigo as ignora. Remover só se necessário, em nova migração |
| 5 | reverter deploy (Vercel "Instant Rollback"); schema continua compatível |
| 6 | `ALTER TABLE … NO FORCE / DISABLE ROW LEVEL SECURITY` em migração nova |
| 7 | voltar `DATABASE_URL` para o papel dono e redeployar |
| 8 | restaurar o default constante em migração nova |
| Desastre | restauração pontual do Neon (janela: Launch até 7 dias, padrão 1 dia; Scale 30 dias) → **ajustar janela para ≥ 7 dias antes da Fase 2** |

Nunca editar migração já aplicada (CLAUDE.md, regra 4).

## Fontes

- PostgreSQL `ALTER TABLE` (default não volátil sem reescrita; `NOT VALID`/`VALIDATE`): https://www.postgresql.org/docs/current/sql-altertable.html
- Neon — branches (cópia; papéis herdados): https://neon.com/docs/manage/branches
- Neon — restore window por plano: https://neon.com/docs/introduction/restore-window · planos: https://neon.com/docs/introduction/plans
- Neon + Vercel — branch por preview: https://neon.com/docs/guides/neon-managed-vercel-integration · https://neon.com/docs/guides/vercel-managed-integration
