import "dotenv/config";
import { materializeRecurrences } from "../lib/recurrence";

/**
 * Executa o motor de recorrência. Rodar periodicamente (ex: cron diário):
 *   npm run tasks:recurrence
 *
 * Idempotente dentro do horizonte: não duplica ocorrências já geradas.
 */
async function main() {
  const leadDays = Number(process.argv[2] ?? 1);
  const result = await materializeRecurrences(leadDays);
  console.log(
    `✓ Recorrência: ${result.created} ocorrência(s) gerada(s) em ${result.series} série(s).`,
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("❌ Recorrência falhou:", err);
  process.exit(1);
});
