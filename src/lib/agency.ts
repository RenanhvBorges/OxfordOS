import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { db } from "@/db";
import { agencySettings } from "@/db/schema";
import { eq } from "drizzle-orm";

/**
 * Dados da agência dona desta instância (uma hospedagem + um banco por
 * agência). O OxfordOS continua sendo o produto (marca Oxford); o nome da
 * agência aparece onde o texto se refere a quem opera o sistema.
 */

/** Nome usado antes do `agency:setup` (instância original da Oxford). */
export const DEFAULT_AGENCY_NAME = process.env.AGENCY_NAME || "Oxford Soluções Digitais";

export const getAgencyName = cache(async (): Promise<string> => {
  // Lido a cada request (nunca congelado no build estático).
  await connection();
  try {
    const [row] = await db
      .select({ name: agencySettings.name })
      .from(agencySettings)
      .where(eq(agencySettings.id, 1))
      .limit(1);
    return row?.name || DEFAULT_AGENCY_NAME;
  } catch {
    return DEFAULT_AGENCY_NAME; // banco indisponível: não derruba a tela de login
  }
});

export async function setAgencyName(name: string) {
  await db
    .insert(agencySettings)
    .values({ id: 1, name, updatedAt: new Date() })
    .onConflictDoUpdate({ target: agencySettings.id, set: { name, updatedAt: new Date() } });
}
