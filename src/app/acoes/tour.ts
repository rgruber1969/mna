"use server";

import { headers } from "next/headers";
import { obterAcesso } from "@/server/services/acesso";
import { registrarTour } from "@/server/services/tour-guiado";

/** Tour guiado: só repassa para a camada de serviços (ADR-0004). */
export async function registrarTourAcao(evento: string): Promise<void> {
  await registrarTour(await obterAcesso(new Headers(await headers())), evento);
}
