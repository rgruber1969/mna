import type { ConteudoMontado } from "./catalogo";
import { montarEmail, type MarcaDoEmail } from "./modelo";
import { remetenteDosEmails } from "./enviar";

/**
 * Prévia de um e-mail, como o destinatário vai recebê-lo: remetente,
 * destinatários, cópias (o sistema não usa cópia nem cópia oculta: listas
 * vazias, mostradas como "nenhuma"), anexos, assunto e o corpo em HTML e em
 * texto. O logo do escritório vai embutido no corpo (não é um anexo que a
 * pessoa abre); na prévia ele aparece no próprio HTML.
 */
export type PreviaDoEmail = {
  remetente: string;
  para: string[];
  cc: string[];
  cco: string[];
  anexos: string[];
  assunto: string;
  html: string;
  texto: string;
};

export function previaDoEmail(d: {
  para: string[];
  conteudo: ConteudoMontado;
  marca?: MarcaDoEmail | null;
}): PreviaDoEmail {
  const email = montarEmail({ para: d.para[0] ?? "", ...d.conteudo, marca: d.marca ?? null });
  let html = email.html ?? "";
  for (const a of email.anexos ?? [])
    html = html.replaceAll(
      `cid:${a.cid}`,
      `data:${a.tipo};base64,${Buffer.from(a.conteudo).toString("base64")}`,
    );
  return {
    remetente: email.de ?? remetenteDosEmails(),
    para: d.para,
    cc: [],
    cco: [],
    // Só anexos de verdade (o logo é imagem embutida no corpo).
    anexos: (email.anexos ?? []).filter((a) => !a.cid).map((a) => a.nome),
    assunto: email.assunto,
    html,
    texto: email.texto,
  };
}
