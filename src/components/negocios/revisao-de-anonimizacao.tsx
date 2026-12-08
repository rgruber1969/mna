"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { decidirAnonimizacaoAcao, revisaoDaAnonimizacaoAcao } from "@/app/acoes/documentos";
import { Janela } from "@/components/ui/janela";
import { Aviso, Carregando, estiloTabela } from "@/components/ui/basicos";

type Revisao = NonNullable<Awaited<ReturnType<typeof revisaoDaAnonimizacaoAcao>>>;

/**
 * Anonimização de clientes no envio (item 33 e V2): mostra quantos nomes de
 * clientes o documento cita (com os nomes só para quem vê a tabela de
 * correspondência), os trechos parecidos para revisar e pergunta se troca
 * pelos códigos.
 */
export function RevisaoDeAnonimizacao({
  versaoId,
  fechar,
  aoDecidir,
}: {
  versaoId: string;
  fechar: () => void;
  aoDecidir: (mensagem: string) => void;
}) {
  const t = useTranslations("documentos.anonimizacao");
  const tc = useTranslations("comum");
  const te = useTranslations("documentos.erros");
  const [revisao, setRevisao] = useState<Revisao | null | undefined>(undefined);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [guardar, setGuardar] = useState(true);
  const [trabalhando, setTrabalhando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    revisaoDaAnonimizacaoAcao(versaoId).then((r) => vivo && setRevisao(r));
    return () => {
      vivo = false;
    };
  }, [versaoId]);

  async function decidir(substituir: boolean) {
    setTrabalhando(true);
    setErro(null);
    const r = await decidirAnonimizacaoAcao(versaoId, {
      substituir,
      parecidos: [...marcados],
      guardarVariacoes: guardar,
    });
    setTrabalhando(false);
    if (r.erro) return setErro(r.erro);
    aoDecidir(substituir ? t("feito", { n: r.substituicoes ?? 0 }) : t("mantido"));
  }

  const total = revisao?.clientes.reduce((s, c) => s + c.ocorrencias, 0) ?? 0;
  return (
    <Janela titulo={t("titulo")} rotuloFechar={tc("fechar")} fechar={fechar} largura="max-w-2xl">
      {revisao === undefined ? (
        <p className="text-muted flex items-center gap-2 text-sm">
          <Carregando /> {t("carregando")}
        </p>
      ) : revisao === null ? (
        <Aviso>{te("naoEncontrado")}</Aviso>
      ) : (
        <div className="space-y-4 text-sm">
          <p className="text-text">{t("explicacao", { titulo: revisao.titulo })}</p>
          <p className="text-muted text-xs">{t("avisoDaDecisao")}</p>
          {erro && <Aviso>{erro}</Aviso>}
          {revisao.clientes.length > 0 && (
            <div>
              <p className="text-text mb-2 font-semibold">
                {t("encontrados", { n: total, clientes: revisao.clientes.length })}
              </p>
              {!revisao.veTabela && <p className="text-muted mb-2 text-xs">{t("semNomes")}</p>}
              <table className={estiloTabela.tabela}>
                <thead className={estiloTabela.cabecalho}>
                  <tr>
                    <th className={estiloTabela.th}>{t("colunaCodigo")}</th>
                    {revisao.veTabela && <th className={estiloTabela.th}>{t("colunaNome")}</th>}
                    <th className={`${estiloTabela.th} text-right`}>{t("colunaOcorrencias")}</th>
                  </tr>
                </thead>
                <tbody>
                  {revisao.clientes.map((c) => (
                    <tr key={c.codigo} className={estiloTabela.linha}>
                      <td className={`${estiloTabela.td} font-mono text-xs`}>{c.codigo}</td>
                      {revisao.veTabela && <td className={estiloTabela.td}>{c.nome}</td>}
                      <td className={`${estiloTabela.td} text-right tabular-nums`}>{c.ocorrencias}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {revisao.parecidos.length > 0 && (
            <div>
              <p className="text-text font-semibold">{t("parecidosTitulo")}</p>
              <p className="text-muted mb-2 text-xs">{t("parecidosTexto")}</p>
              <ul className="space-y-2">
                {revisao.parecidos.map((p) => (
                  <li key={p.trecho}>
                    <label className="border-border flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={marcados.has(p.trecho)}
                        onChange={() =>
                          setMarcados((x) => {
                            const n = new Set(x);
                            if (n.has(p.trecho)) n.delete(p.trecho);
                            else n.add(p.trecho);
                            return n;
                          })
                        }
                      />
                      <span>
                        <span className="text-text font-medium">“{p.trecho}”</span>{" "}
                        <span className="text-muted text-xs">
                          {p.nome
                            ? t("parecidoCom", { nome: p.nome, codigo: p.codigo ?? "" })
                            : t("parecidoSemNome")}
                          {" · "}
                          {t("semelhanca", { p: Math.round(p.semelhanca * 100) })}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {revisao.veTabela && (
                <label className="text-muted mt-2 flex items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={guardar}
                    onChange={(e) => setGuardar(e.target.checked)}
                  />
                  {t("guardarVariacoes")}
                </label>
              )}
            </div>
          )}
          {/\.pdf$/i.test(revisao.nomeArquivo) && <p className="text-muted text-xs">{t("pdf")}</p>}
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button type="button" onClick={fechar} className="text-muted px-3 py-1.5 text-sm">
              {t("depois")}
            </button>
            <button
              type="button"
              disabled={trabalhando}
              onClick={() => decidir(false)}
              className="border-border text-text rounded-md border px-3 py-1.5 text-sm font-medium"
            >
              {t("manter")}
            </button>
            <button
              type="button"
              disabled={trabalhando}
              onClick={() => decidir(true)}
              className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-semibold disabled:opacity-60"
            >
              {trabalhando ? t("trocando") : t("substituir")}
            </button>
          </div>
        </div>
      )}
    </Janela>
  );
}
