import "dotenv/config";
import { seedRolesAndPermissions } from "./seed-core";

/** Seed idempotente: pode rodar quantas vezes for preciso (ver seed-core). */
async function main() {
  console.log("🌱 Seed OxfordOS — iniciando\n");
  await seedRolesAndPermissions();
  console.log("\n🌱 Seed concluído.");
  process.exit(0);
}

main().catch((err) => {
  console.error("❌ Seed falhou:", err);
  process.exit(1);
});
