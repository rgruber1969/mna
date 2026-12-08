// Extrai o texto dos documentos já enviados para a busca por conteúdo
// (ADR-0022). Documentos novos já são lidos no envio. Pode rodar de novo.
// Uso: pnpm documentos:indexar
import { banco } from "@/server/db/cliente";
import { tenant } from "@/server/db/esquema";
import { indexarVersoesSemTexto, lerImagensDoOfficeJaEnviado } from "@/server/services/texto-de-documento";
import { processarVetoresPendentesDeTodos } from "@/server/services/vetores-de-documentos";

for (const t of await banco().select({ id: tenant.id, slug: tenant.slug }).from(tenant)) {
  const r = await indexarVersoesSemTexto(t.id);
  if (r.lidas) console.log(`${t.slug}: ${r.lidas} versão(ões) lida(s), ${r.comTexto} com texto.`);
  // Word e PowerPoint com texto e imagens enviados antes de 2026-12-07: OCR das imagens.
  const ocr = await lerImagensDoOfficeJaEnviado(t.id);
  if (ocr) console.log(`${t.slug}: ${ocr} Word/PowerPoint com imagens na fila do OCR.`);
}
// Busca por assunto (ADR-0031): vetores das versões que ainda não têm (ex.: depois da troca
// do modelo em 2026-12-08). A tarefa periódica também faz isso, aos poucos.
let vetores = 0;
for (
  let n = await processarVetoresPendentesDeTodos(20);
  n > 0;
  n = await processarVetoresPendentesDeTodos(20)
) {
  vetores += n;
  console.log(`busca por assunto: ${vetores} versão(ões) com vetores recalculados...`);
}
console.log("Pronto.");
process.exit(0);
