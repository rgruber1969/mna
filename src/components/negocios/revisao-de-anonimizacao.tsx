"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  decidirAnonimizacaoAcao,
  previaDaAnonimizacaoAcao,
  revisaoDaAnonimizacaoAcao,
} from "@/app/acoes/documentos";
import { Janela } from "@/components/ui/janela";
import { Ajuda, Aviso, Carregando, estiloTabela } from "@/components/ui/basicos";

type Revisao = NonNullable<Awaited<ReturnType<typeof revisaoDaAnonimizacaoAcao>>>;

/**
 * Anonimização de clientes no envio (item 33 e V2): mostra quantos nomes de
 * clientes o documento cita (com os nomes só para quem vê a tabela de
 * correspondência), os trechos parecidos para revisar e pergunta se troca
 * pelos códigos. Imagens (foto, escaneado, tabela colada): espera o OCR,
 * mostra as tarjas propostas e a prévia (ADR-0029, adendo de 2026-12-08).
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
  // Qual botão foi clicado: "Trocando os nomes…" só quando é a troca.
  const [trocando, setTrocando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const lendoAgora = revisao?.imagens?.situacao === "lendo";
  useEffect(() => {
    let vivo = true;
    const carregar = () => revisaoDaAnonimizacaoAcao(versaoId).then((r) => vivo && setRevisao(r));
    // Enquanto o OCR lê as imagens, pergunta de novo a cada 10 s: ao terminar, as
    // tarjas aparecem e os botões liberam sem fechar a janela (teste de 2026-12-19).
    const intervalo = lendoAgora ? window.setInterval(carregar, 10_000) : undefined;
    if (revisao === undefined) carregar();
    return () => {
      vivo = false;
      if (intervalo) window.clearInterval(intervalo);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega só ao mudar a versão ou a situação da leitura
  }, [versaoId, lendoAgora]);

  async function previa() {
    setTrabalhando(true);
    setErro(null);
    const r = await previaDaAnonimizacaoAcao(versaoId, [...marcados]);
    setTrabalhando(false);
    if (r.erro) return setErro(r.erro);
    if (r.url) window.location.assign(r.url);
  }

  async function decidir(substituir: boolean) {
    setTrabalhando(true);
    setTrocando(substituir);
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
  const imagens = revisao?.imagens ?? null;
  const lendo = imagens?.situacao === "lendo";
  const nadaAchado = !!revisao && revisao.clientes.length === 0 && revisao.parecidos.length === 0;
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
          <p className="text-text">
            {t(imagens ? "explicacaoImagens" : "explicacao", { titulo: revisao.titulo })}{" "}
            {imagens && <Ajuda texto={t("imagens.ajuda")} />}
          </p>
          <p className="text-muted text-xs">{t("avisoDaDecisao")}</p>
          {erro && <Aviso>{erro}</Aviso>}
          {imagens && (
            <div>
              {lendo ? (
                <p className="text-muted flex items-center gap-2">
                  <Carregando /> {t("imagens.lendo")}
                </p>
              ) : imagens.situacao === "pronta" ? (
                <p className="text-text">
                  {imagens.tarjas > 0 ? t("imagens.tarjas", { n: imagens.tarjas }) : t("imagens.semNomes")}
                  {imagens.paginasTotal != null &&
                    imagens.paginasLidas != null &&
                    imagens.paginasTotal > imagens.paginasLidas && (
                      <span className="text-muted text-xs">
                        {" "}
                        {t("imagens.parcial", { lidas: imagens.paginasLidas, total: imagens.paginasTotal })}
                      </span>
                    )}
                </p>
              ) : (
                <Aviso>{t("imagens.naoLidas")}</Aviso>
              )}
              {!lendo && <p className="text-muted mt-1 text-xs">{t("imagens.confira")}</p>}
            </div>
          )}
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
          {/\.pdf$/i.test(revisao.nomeArquivo) && !nadaAchado && (
            <p className="text-muted text-xs">{t("pdf")}</p>
          )}
          {lendo && <p className="text-warning text-right text-xs">{t("imagens.botoesTravados")}</p>}
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button type="button" onClick={fechar} className="text-muted px-3 py-1.5 text-sm">
              {t("depois")}
            </button>
            {imagens && !lendo && !nadaAchado && (
              <button
                type="button"
                disabled={trabalhando}
                onClick={previa}
                className="border-border text-text rounded-md border px-3 py-1.5 text-sm font-medium disabled:opacity-60"
              >
                {t("imagens.previa")}
              </button>
            )}
            <button
              type="button"
              disabled={trabalhando || lendo}
              onClick={() => decidir(false)}
              className="border-border text-text rounded-md border px-3 py-1.5 text-sm font-medium disabled:opacity-60"
            >
              {trabalhando && !trocando ? t("liberando") : nadaAchado ? t("liberarComoEsta") : t("manter")}
            </button>
            {!nadaAchado && (
              <button
                type="button"
                disabled={trabalhando || lendo}
                onClick={() => decidir(true)}
                className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-semibold disabled:opacity-60"
              >
                {trabalhando && trocando ? t("trocando") : t("substituir")}
              </button>
            )}
          </div>
        </div>
      )}
    </Janela>
  );
}
