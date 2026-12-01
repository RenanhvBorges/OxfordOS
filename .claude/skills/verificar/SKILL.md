---
name: verificar
description: Roda lint, checagem de tipos e build local do OxfordOS e resume os problemas encontrados.
disable-model-invocation: true
---

Execute, nesta ordem, e reporte o resultado de cada um (não corrija nada sem pedir):

1. `npm run lint`
2. `npx tsc --noEmit`
3. `npm run build:app` (build sem migrar o banco)

Se `node_modules` não existir, avise e rode `npm install` primeiro.
Resuma em português: o que passou, o que falhou (arquivo:linha) e a causa provável, marcando o que é hipótese.
