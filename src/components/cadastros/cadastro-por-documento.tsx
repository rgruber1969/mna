"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  confirmarCadastroAcao,
  proporCadastroAcao,
  type EstadoDoCadastro,
} from "@/app/acoes/cadastro-por-documento";
import type { Proposta } from "@/server/services/cadastro-por-documento";
import { formatarCnpj, mascararCpf, mascararDocumento } from "@/config/documentos";
import { Ajuda, Aviso, Botao } from "@/components/ui/basicos";
import { Janela } from "@/components/ui/janela";

type EmpresaSel = Omit<Proposta["empresas"][number], "socios"> & {
  incluir: boolean;
  completarId: string | null;
  socios: (Proposta["empresas"][number]["socios"][number] & { incluir: boolean })[];
};
type PessoaSel = Proposta["pessoas"][number] & {
  incluir: boolean;
  /** Nome como saiu do documento, quando a pessoa foi ligada ao cadastro de onde a tela foi aberta. */
  nomeLido?: string;
};

/** Cadastro de onde a tela foi aberta ("Completar dados com documento"). */
export type AlvoDoDocumento = { tipo: "pessoa" | "empresa"; id: string; nome: string };

const semAcento = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

/**
 * Aberto de uma pessoa: a pessoa lida do documento é ligada a ela (a mesma, pelo cadastro; ou a
 * única lida; ou a de mesmo nome). Se nenhuma servir, ela entra na lista para receber o documento.
 * Só ela vem marcada; os campos dela só são completados onde estão vazios.
 */
function ligarAoAlvo(lista: PessoaSel[], alvo: AlvoDoDocumento): PessoaSel[] {
  let i = lista.findIndex((x) => x.existenteId === alvo.id);
  if (i < 0) {
    const livres = lista.map((x, j) => (x.existenteId ? -1 : j)).filter((j) => j >= 0);
    i =
      livres.length === 1
        ? livres[0]
        : (livres.find((j) => semAcento(lista[j].nome) === semAcento(alvo.nome)) ?? -1);
  }
  const marcadas = lista.map((x) => ({ ...x, incluir: false }));
  if (i < 0) return [{ cpf: "", nome: alvo.nome, existenteId: alvo.id, incluir: true }, ...marcadas];
  const lida = marcadas[i];
  marcadas[i] = {
    ...lida,
    existenteId: alvo.id,
    nome: alvo.nome,
    incluir: true,
    ...(lida.nome && semAcento(lida.nome) !== semAcento(alvo.nome) ? { nomeLido: lida.nome } : {}),
  };
  return marcadas;
}

const CATEGORIAS_EMPRESA = [
  "cartao-cnpj",
  "contrato-social",
  "alteracao-contratual",
  "procuracao",
  "certidao",
  "outro",
];
const CATEGORIAS_PESSOA = ["cpf", "rg", "cnh", "comprovante-endereco", "certidao-estado-civil", "outro"];

const entrada =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-2 py-1 text-sm outline-none";

/**
 * Cadastro a partir de documento (ADR-0021): envia o PDF, confere a proposta
 * (empresas, sócios e outras pessoas encontradas) e grava só o que marcar.
 * O mesmo formulário guarda o arquivo, para virar anexo na confirmação.
 */
/** Mesmo limite do servidor (10 MB). */
const TAMANHO_MAXIMO = 10 * 1024 * 1024;

export function CadastroPorDocumento({
  iaDisponivel = false,
  imagemIaDisponivel = false,
  alvo,
}: {
  alvo?: AlvoDoDocumento;
  iaDisponivel?: boolean;
  /** "Ler a imagem com IA" (adendo de 2026-12-12 ao ADR-0030): chave própria do tenant. */
  imagemIaDisponivel?: boolean;
}) {
  const t = useTranslations("cadastros.porDocumento");
  const tIa = useTranslations("cadastroPorIa");
  const tAnexo = useTranslations("cadastros.anexos");
  const form = useRef<HTMLFormElement>(null);
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const [lida, setLida] = useState<{
    temTexto: boolean;
    viaOcr: boolean;
    ocrParcial: boolean;
    paginasOcr?: Proposta["paginasOcr"];
    leituraPorIa: Proposta["leituraPorIa"];
    leituraDeImagemPorIa: Proposta["leituraDeImagemPorIa"];
  } | null>(null);
  const [lendo, setLendo] = useState<"local" | "ia" | "imagem" | null>(null);
  const [confirmarImagem, setConfirmarImagem] = useState(false);
  const [empresas, setEmpresas] = useState<EmpresaSel[]>([]);
  const [pessoas, setPessoas] = useState<PessoaSel[]>([]);
  const [guardar, setGuardar] = useState(true);
  const [categoria, setCategoria] = useState("outro");
  const [resultado, setResultado] = useState<NonNullable<EstadoDoCadastro>["resultado"] | null>(null);
  const [segundos, setSegundos] = useState(0);

  // Contador de segundos enquanto lê (o OCR e a IA podem levar alguns segundos).
  useEffect(() => {
    if (!pendente || !lendo) return;
    const id = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [pendente, lendo]);

  // Ao sair da tela (ela fica guardada pela navegação), limpa o resultado e a proposta anteriores.
  useEffect(
    () => () => {
      setResultado(null);
      setLida(null);
      setErro(null);
      setEmpresas([]);
      setPessoas([]);
    },
    [],
  );

  // Mensagem de erro visível onde a pessoa está (perto do botão), não só no topo.
  const avisarErro = (e: string | null) => {
    setErro(e);
    if (e) requestAnimationFrame(() => form.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  // Fora da transição: dentro dela o "Lendo…" só apareceria quando a leitura já tivesse acabado.
  const ler = (modo: "local" | "ia" | "imagem" = "local") => {
    // Arquivo grande demais: avisa antes de enviar (o servidor recusaria sem mensagem clara).
    const arquivo = (form.current?.elements.namedItem("arquivo") as HTMLInputElement | null)?.files?.[0];
    if (arquivo && arquivo.size > TAMANHO_MAXIMO) {
      avisarErro(tAnexo("erros.grande"));
      return;
    }
    setSegundos(0);
    setLendo(modo);
    setErro(null);
    setResultado(null);
    iniciar(async () => {
      const dados = new FormData(form.current!);
      if (modo === "ia") dados.set("ia", "1");
      if (modo === "imagem") dados.set("ia", "imagem");
      const r = await proporCadastroAcao(dados);
      if (r?.erro || !r?.proposta) {
        avisarErro(r?.erro ?? null);
        setLida(null);
        return;
      }
      const p = r.proposta;
      setLida({
        temTexto: p.temTexto,
        viaOcr: p.viaOcr,
        ocrParcial: p.ocrParcial,
        paginasOcr: p.paginasOcr,
        leituraPorIa: p.leituraPorIa,
        leituraDeImagemPorIa: p.leituraDeImagemPorIa,
      });
      setCategoria(p.categoriaSugerida);
      setEmpresas(
        p.empresas.map((e) => ({
          ...e,
          incluir: true,
          completarId: e.parecida?.id ?? null,
          socios: e.socios.map((s) => ({ ...s, incluir: true })),
        })),
      );
      // Já cadastrada: marcar não cria nada, só indica onde guardar o documento (vem marcada
      // quando não há empresa, para o anexo ir para ela).
      const lista = p.pessoas.map((x) => ({
        ...x,
        incluir: x.existenteId ? p.empresas.length === 0 : !!x.nome,
      }));
      setPessoas(alvo?.tipo === "pessoa" ? ligarAoAlvo(lista, alvo) : lista);
    });
  };

  const confirmar = () => {
    setLendo(null);
    setErro(null);
    iniciar(async () => {
      const dados = new FormData(form.current!);
      dados.set(
        "selecao",
        JSON.stringify({
          empresas,
          pessoas,
          anexo: { guardar, categoria },
          ...(alvo ? { alvo: { tipo: alvo.tipo, id: alvo.id } } : {}),
        }),
      );
      const r = await confirmarCadastroAcao(dados);
      if (r?.erro)
        setErro(r.erro); // aparece perto do botão
      else if (r?.resultado) {
        setResultado(r.resultado);
        setLida(null);
        setEmpresas([]);
        setPessoas([]);
        form.current?.reset();
        requestAnimationFrame(() => form.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
      }
    });
  };

  const mudarEmpresa = (i: number, mudanca: Partial<EmpresaSel>) =>
    setEmpresas((l) => l.map((e, j) => (j === i ? { ...e, ...mudanca } : e)));
  const mudarSocio = (i: number, k: number, mudanca: Partial<EmpresaSel["socios"][number]>) =>
    setEmpresas((l) =>
      l.map((e, j) =>
        j === i ? { ...e, socios: e.socios.map((s, m) => (m === k ? { ...s, ...mudanca } : s)) } : e,
      ),
    );
  const mudarPessoa = (i: number, mudanca: Partial<PessoaSel>) =>
    setPessoas((l) => l.map((p, j) => (j === i ? { ...p, ...mudanca } : p)));

  const nada = empresas.length === 0 && pessoas.length === 0;
  const temEmpresaMarcada = empresas.some((e) => e.incluir);
  const categorias = (alvo ? alvo.tipo === "empresa" : temEmpresaMarcada)
    ? CATEGORIAS_EMPRESA
    : CATEGORIAS_PESSOA;
  const situacao = (existenteId: string | null) =>
    existenteId ? <span className="text-muted text-xs">{t("jaCadastrada")}</span> : null;

  return (
    <form ref={form} onSubmit={(e) => e.preventDefault()}>
      {erro && nada && <Aviso>{erro}</Aviso>}
      {resultado && (
        <div
          role="status"
          className="border-success bg-success-soft mb-4 rounded-md border px-3 py-2 text-sm"
        >
          <p className="text-success font-semibold">
            {resultado.empresasCriadas + resultado.pessoasCriadas + resultado.pessoasCompletadas > 0
              ? t("cadastrado", {
                  empresas: resultado.empresasCriadas,
                  pessoas: resultado.pessoasCriadas,
                  atualizadas: resultado.pessoasCompletadas,
                })
              : resultado.anexoGuardado
                ? t("soDocumentoGuardado")
                : t("nadaNovo")}
          </p>
          <p className="text-text">
            {t("resultado", {
              empresas: resultado.empresasCriadas,
              pessoas: resultado.pessoasCriadas,
              vinculos: resultado.vinculosCriados,
            })}
          </p>
          {resultado.pessoasCompletadas > 0 && (
            <p className="text-muted">{t("pessoasCompletadas", { n: resultado.pessoasCompletadas })}</p>
          )}
          {resultado.anexoGuardado && <p className="text-muted">{t("anexoGuardado")}</p>}
          {resultado.falhasTraduzidas.map((f) => (
            <p key={f} className="text-danger">
              {f}
            </p>
          ))}
          {resultado.destino && (
            <Link
              href={resultado.destino}
              className="bg-primary text-primary-foreground mt-2 inline-block rounded-md px-4 py-2 text-sm font-medium"
            >
              {t("abrirCadastro")}
            </Link>
          )}
        </div>
      )}

      <p className="text-muted mb-4 text-sm">
        {t("explicacao")} <Ajuda texto={t("ocrAjuda")} />
      </p>
      <input
        type="file"
        name="arquivo"
        required
        accept="application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx,image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
        aria-label={t("arquivo")}
        onChange={() => setLida(null)}
        className="text-muted file:border-border file:bg-background file:text-primary mb-4 block text-xs file:mr-4 file:rounded-md file:border file:px-3 file:py-1.5 file:text-sm file:font-medium"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Botao type="button" onClick={() => ler("local")} disabled={pendente}>
          {pendente && lendo === "local" ? t("lendo") : t("ler")}
        </Botao>
        {iaDisponivel && (
          <button
            type="button"
            onClick={() => ler("ia")}
            disabled={pendente}
            className="border-primary text-primary rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-60"
          >
            {pendente && lendo === "ia" ? tIa("lendo") : tIa("ler")}
          </button>
        )}
        {imagemIaDisponivel && (
          <button
            type="button"
            onClick={() => {
              if (!form.current?.reportValidity()) return;
              setConfirmarImagem(true);
            }}
            disabled={pendente}
            className="border-primary text-primary rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-60"
          >
            {pendente && lendo === "imagem" ? tIa("imagem.lendo") : tIa("imagem.ler")}
          </button>
        )}
        <Ajuda texto={t("leiturasAjuda")} />
      </div>
      {pendente && lendo && (
        <div role="status" aria-live="polite" className="mt-3">
          <div className="bg-border h-1.5 w-full overflow-hidden rounded-full">
            <div className="bg-primary barra-indeterminada h-full w-1/3 rounded-full" />
          </div>
          <p className="text-muted mt-1 text-xs">{t("lendoHa", { segundos })}</p>
        </div>
      )}
      {confirmarImagem && (
        <Janela
          titulo={tIa("imagem.confirmarTitulo")}
          rotuloFechar={tIa("imagem.cancelar")}
          fechar={() => setConfirmarImagem(false)}
          largura="max-w-lg"
        >
          <div className="space-y-3 text-sm">
            <p className="text-text whitespace-pre-line">{tIa("imagem.aviso")}</p>
            <div className="flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmarImagem(false)}
                className="border-border text-text rounded-md border px-4 py-2 text-sm font-medium"
              >
                {tIa("imagem.cancelar")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmarImagem(false);
                  ler("imagem");
                }}
                className="bg-primary text-primary-foreground rounded-md px-4 py-2 text-sm font-medium"
              >
                {tIa("imagem.enviar")}
              </button>
            </div>
          </div>
        </Janela>
      )}

      {lida && (
        <section aria-label={t("proposta")} className="border-border mt-6 border-t pt-4">
          {!lida.temTexto && <Aviso>{t("semTexto")}</Aviso>}
          {lida.viaOcr && (
            <Aviso>
              {lida.ocrParcial
                ? t("viaOcrParcial", {
                    lidas: lida.paginasOcr?.lidas ?? 8,
                    total: lida.paginasOcr?.total ?? 0,
                  })
                : t("viaOcr")}{" "}
              <Ajuda texto={t("ocrAjuda")} />
            </Aviso>
          )}
          {lida.leituraPorIa && (
            <Aviso tipo={lida.leituraPorIa === "usada" ? "ok" : "erro"}>{tIa(lida.leituraPorIa)}</Aviso>
          )}
          {lida.leituraDeImagemPorIa && (
            <Aviso tipo={lida.leituraDeImagemPorIa === "usada" ? "ok" : "erro"}>
              {tIa(`imagem.${lida.leituraDeImagemPorIa}`)}
            </Aviso>
          )}
          {lida.temTexto && nada && <p className="text-muted text-sm">{t("nadaEncontrado")}</p>}

          {empresas.map((e, i) => (
            <fieldset key={e.cnpj} className="border-border mb-4 rounded-md border p-4">
              <legend className="px-1 text-sm font-medium">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={e.incluir}
                    onChange={(x) => mudarEmpresa(i, { incluir: x.target.checked })}
                  />
                  {t("empresa", { cnpj: formatarCnpj(e.cnpj) })}
                </label>
              </legend>
              {situacao(e.existenteId)}
              {e.consultada && <p className="text-muted mb-2 text-xs">{t("origemReceita")}</p>}
              {!e.consultada && !e.existenteId && (
                <p className="text-warning mb-2 text-xs">{t("semConsulta")}</p>
              )}
              {e.parecida && !e.existenteId && (
                <div className="text-text mb-2 text-xs">
                  <p className="mb-1">{t("parecida", { nome: e.parecida.nome })}</p>
                  <label className="mr-4 inline-flex items-center gap-1">
                    <input
                      type="radio"
                      name={`parecida-${i}`}
                      checked={e.completarId === e.parecida.id}
                      onChange={() => mudarEmpresa(i, { completarId: e.parecida!.id })}
                    />
                    {t("completarParecida")}
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input
                      type="radio"
                      name={`parecida-${i}`}
                      checked={e.completarId === null}
                      onChange={() => mudarEmpresa(i, { completarId: null })}
                    />
                    {t("criarNova")}
                  </label>
                </div>
              )}
              {!e.existenteId && (
                <label className="mb-2 block text-xs">
                  {t("razaoSocial")}
                  <input
                    className={entrada}
                    value={e.razaoSocial}
                    onChange={(x) => mudarEmpresa(i, { razaoSocial: x.target.value })}
                  />
                </label>
              )}
              {e.existenteId && <p className="text-text text-sm">{e.razaoSocial}</p>}
              {e.socios.length > 0 && (
                <>
                  <p className="text-text mt-4 mb-1 text-xs font-medium">{t("socios")}</p>
                  <ul className="space-y-2">
                    {e.socios.map((s, k) => (
                      <li key={`${s.nome}-${k}`} className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          aria-label={t("incluirSocio", { nome: s.nome })}
                          checked={s.incluir && e.incluir}
                          disabled={!e.incluir}
                          onChange={(x) => mudarSocio(i, k, { incluir: x.target.checked })}
                          className="mt-2"
                        />
                        <span className="min-w-0 flex-1">
                          {s.existenteId ? (
                            <span className="text-text text-sm">{s.nome}</span>
                          ) : (
                            <input
                              className={entrada}
                              aria-label={t("nomeDe", { nome: s.nome })}
                              value={s.nome}
                              onChange={(x) => mudarSocio(i, k, { nome: x.target.value })}
                            />
                          )}
                          <span className="text-muted block text-xs">
                            {[
                              s.qualificacao,
                              s.percentual && tIa("participacao", { percentual: s.percentual }),
                              s.tipo === "pj" && t("empresaSocia"),
                              s.cpf && `CPF ${mascararCpf(s.cpf)}`,
                            ]
                              .filter(Boolean)
                              .join(" · ")}{" "}
                            {s.existenteId && `· ${t("jaCadastrada")}`}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </fieldset>
          ))}

          {pessoas.length > 0 && (
            <fieldset className="border-border mb-4 rounded-md border p-4">
              <legend className="px-1 text-sm font-medium">{t("outrasPessoas")}</legend>
              <ul className="space-y-2">
                {pessoas.map((p, i) => (
                  <li key={`${p.cpf}-${i}`} className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      aria-label={t("incluirPessoa", { cpf: p.cpf ? mascararCpf(p.cpf) : p.nome })}
                      checked={p.incluir}
                      onChange={(x) => mudarPessoa(i, { incluir: x.target.checked })}
                      className="mt-2"
                    />
                    <span className="min-w-0 flex-1">
                      {!p.existenteId && (
                        <input
                          className={entrada}
                          placeholder={t("nomeDaPessoa")}
                          aria-label={t("nomeDaPessoaCpf", { cpf: p.cpf ? mascararCpf(p.cpf) : p.nome })}
                          value={p.nome}
                          onChange={(x) => mudarPessoa(i, { nome: x.target.value })}
                        />
                      )}
                      {p.existenteId && p.nome && <span className="text-text block text-sm">{p.nome}</span>}
                      {p.nomeLido && (
                        <span className="text-warning block text-xs">
                          {t("nomeNoDocumento", { nome: p.nomeLido })}
                        </span>
                      )}
                      <span className="text-muted block text-xs">
                        {[
                          p.cpf && `CPF ${mascararCpf(p.cpf)}`,
                          p.documento &&
                            t(p.documento.tipo === "cnh" ? "identidadeCnh" : "identidadeRg", {
                              numero: mascararDocumento(p.documento.numero),
                            }),
                          p.passaporte &&
                            t(p.passaporte.tipo === "visto" ? "identidadeVisto" : "identidadePassaporte", {
                              numero: mascararDocumento(p.passaporte.numero),
                            }),
                          p.dataNascimento &&
                            t("nascimento", { data: p.dataNascimento.split("-").reverse().join("/") }),
                          p.nacionalidade && t("nacionalidade", { codigo: p.nacionalidade }),
                          p.email,
                          p.telefone,
                          p.cargo,
                          p.percentual && tIa("participacao", { percentual: p.percentual }),
                        ]
                          .filter(Boolean)
                          .join(" · ")}{" "}
                        {p.existenteId && `· ${t("jaCadastradaUsar")}`}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}

          {!nada && (
            <>
              <label className="mb-2 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={guardar} onChange={(x) => setGuardar(x.target.checked)} />
                {temEmpresaMarcada ? t("guardarNaEmpresa") : t("guardarNaPessoa")}
              </label>
              {guardar && (
                <label className="mb-4 block text-sm">
                  <span className="text-text mb-1 block font-medium">{tAnexo("categoria")}</span>
                  <select
                    value={categorias.includes(categoria) ? categoria : "outro"}
                    onChange={(x) => setCategoria(x.target.value)}
                    className="border-border bg-background text-text w-full rounded-md border px-3 py-2 text-sm"
                  >
                    {categorias.map((c) => (
                      <option key={c} value={c}>
                        {tAnexo(`categorias.${c}` as "categorias.outro")}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {erro && <Aviso>{erro}</Aviso>}
              <Botao type="button" onClick={confirmar} disabled={pendente}>
                {pendente && !lendo ? t("cadastrando") : t("cadastrar")}
              </Botao>
            </>
          )}
        </section>
      )}
    </form>
  );
}
