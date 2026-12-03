---
name: nova-migracao
description: Fluxo seguro para criar uma migração de banco (Drizzle) no OxfordOS, com revisão antes do commit.
disable-model-invocation: true
---

Migrações rodam automaticamente em todo deploy, então siga o fluxo e pare nos pontos de confirmação.

1. Entenda a mudança pedida e proponha o ajuste em `src/db/schema.ts`. **Peça OK antes de editar.**
2. Após o OK, edite apenas `schema.ts`.
3. Rode `npm run db:generate` (nunca escreva nem edite migração à mão).
4. Leia o SQL novo em `src/db/migrations/` e explique ao dono, em linguagem simples, o que ele faz.
5. Acione o agente `revisor-migracoes` e apresente o veredito.
6. Não rode `db:migrate` nem `db:push` sem pedido explícito (afeta o banco configurado em `.env`).
7. Lembre de ajustar seed/código dependentes, listando-os para o dono decidir.
