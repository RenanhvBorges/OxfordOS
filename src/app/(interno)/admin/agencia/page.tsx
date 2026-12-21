import { getAgencyName } from "@/lib/agency";
import { AgencyForm } from "./agency-form";

// Dados da agência dona desta instância (uma hospedagem + um banco por agência).
export default async function AgenciaPage() {
  const name = await getAgencyName();
  return <AgencyForm name={name} />;
}
