import "dotenv/config";
import { syncAllIntegrations } from "../lib/metrics-service";

/**
 * Coleta periódica de métricas das plataformas de anúncio (cron).
 *   npm run ads:sync
 *
 * Em ADS_MODE=live usa as APIs reais; caso contrário, dados de exemplo.
 * Resiliente: falha em uma integração não derruba as demais.
 */
async function main() {
  const res = await syncAllIntegrations();
  console.log(
    `✓ Ads sync: ${res.ok}/${res.total} integração(ões) atualizada(s). ADS_MODE=${process.env.ADS_MODE || "sample"}`,
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("❌ Ads sync falhou:", err);
  process.exit(1);
});
