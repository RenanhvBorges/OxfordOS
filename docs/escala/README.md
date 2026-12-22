# Escala — OxfordOS como SaaS multi-agência

Documentos da missão de transformar o OxfordOS em plataforma multi-tenant (Oxford é a primeira organização).

- [00-diagnostico.md](00-diagnostico.md) — estado atual: tabelas, acessos ao banco, marca fixa, env, jobs, riscos
- [01-plano.md](01-plano.md) — fases 1–7, dependências, rollback, pré-requisitos externos
- [publicacao-fases-1-e-2.md](publicacao-fases-1-e-2.md) — roteiro para publicar as Fases 1 e 2, em 7 etapas (com [ensaio-fase-2.sql](ensaio-fase-2.sql), que não grava nada)
- ADRs:
  - [0001 — Tenancy e RLS](adr/0001-tenancy-e-rls.md)
  - [0002 — Fila de jobs (Inngest)](adr/0002-fila-de-jobs.md)
  - [0003 — Migração sem downtime](adr/0003-migracao-sem-downtime.md)
  - [0004 — Cifra com versão de chave](adr/0004-cifra-com-versao-de-chave.md)
  - [0005 — URL do portal multi-tenant](adr/0005-url-do-portal-multi-tenant.md)
  - [0006 — Provedor de e-mail](adr/0006-provedor-de-email.md)
  - [0007 — Observabilidade](adr/0007-observabilidade.md)

Status: **Fases 0 e 1 publicadas em 22/12/2026; Fase 2 pronta em PRs, em publicação por etapas** (ver o roteiro). Decisões D1–D7 da missão são a base; ADRs só as detalham.
