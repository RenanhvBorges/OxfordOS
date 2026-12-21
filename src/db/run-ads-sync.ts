import "dotenv/config";
import { syncAllIntegrations } from "../lib/metrics-service";
import { listOperatingOrgIds } from "../lib/org-members";
import { log } from "../lib/log";

/**
 * Coleta periódica de métricas das plataformas de anúncio (cron).
 *   npm run ads:sync
 *
 * Em ADS_MODE=live usa as APIs reais; caso contrário, dados de exemplo.
 * Resiliente: falha em uma integração não derruba as demais.
 */
async function main() {
  // Uma organização por vez; a falha de uma não para as outras.
  let total = 0;
  let ok = 0;
  let failedOrgs = 0;
  for (const orgId of await listOperatingOrgIds()) {
    try {
      const res = await syncAllIntegrations(orgId);
      total += res.total;
      ok += res.ok;
    } catch (err) {
      failedOrgs++;
      // log redige segredos (a mensagem de erro de API pode trazer trechos da requisição).
      log.error("ads sync falhou numa organização", { orgId, err });
    }
  }
  console.log(
    `✓ Ads sync: ${ok}/${total} integração(ões) atualizada(s). ADS_MODE=${process.env.ADS_MODE || "sample"}`,
  );
  // Falha em alguma organização: sai com erro para o agendador acusar (sem
  // deixar de tentar as demais).
  process.exit(failedOrgs > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("❌ Ads sync falhou:", err);
  process.exit(1);
});
