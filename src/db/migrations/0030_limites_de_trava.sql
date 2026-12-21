-- Fase 2e (contrair) — parte 1 de 2: limites de espera por trava.
-- A parte 2 (0031, gerada do schema.ts) troca o default de organization_id
-- nas 42 tabelas tenant. Cada ALTER pega uma trava exclusiva na tabela e a
-- mantém até o commit; enquanto espera a trava, o app enfileira atrás dele.
-- Por isso a espera é curta (3s): falhar rápido é barato. As migrações
-- pendentes rodam numa única transação (migrador do Drizzle, conferido em
-- drizzle-orm/pg-core/dialect.js), então estes limites valem também para a
-- 0031. Estourou: a transação desfaz tudo, o build falha e a versão anterior
-- continua no ar — basta refazer o deploy.
SET LOCAL lock_timeout = '3s';
--> statement-breakpoint
SET LOCAL statement_timeout = '60s';
