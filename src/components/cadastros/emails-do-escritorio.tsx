"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { previaDoModeloAcao } from "@/app/acoes/emails";
import {
  configurarRemetenteAcao,
  previaComTextosAcao,
  removerRemetenteAcao,
  salvarTextosDoEmailAcao,
  verificarRemetenteAcao,
} from "@/app/acoes/emails-personalizados";
import { comConfirmacao } from "@/components/acesso/confirmacao-recente";
import { Abas, PainelDeAba } from "@/components/ui/abas";
import { Ajuda, Aviso } from "@/components/ui/basicos";
import { BotaoDePreviaDeEmail } from "@/components/ui/previa-de-email";
import type { ModeloDeEmailNaLista } from "@/server/services/emails";
import type { EnvioDoTenant, TextosDoEmail } from "@/server/services/emails-personalizados";

const LIMITE = { introducao: 600, assinatura: 400 };
const botao = "border-border text-text rounded-md border px-3 py-1.5 text-sm font-medium";
const botaoPrimario =
  "bg-primary text-primary-foreground rounded-md disabled:opacity-60 px-3 py-1.5 text-sm font-medium";

/** Configurações → E-mails (ADR-0032): modelos com introdução e assinatura do escritório; envio e remetente. */
export function EmailsDoEscritorio({
  modelos,
  textos,
  envio,
}: {
  modelos: ModeloDeEmailNaLista[];
  textos: Partial<Record<string, TextosDoEmail>>;
  envio: EnvioDoTenant;
}) {
  const t = useTranslations("configuracoes.emails");
  return (
    <Abas
      parametro="secao"
      abas={[
        { id: "modelos", rotulo: t("abaModelos") },
        { id: "envio", rotulo: t("abaEnvio") },
      ]}
    >
      <PainelDeAba id="modelos">
        <ModelosDeEmail modelos={modelos} textos={textos} />
      </PainelDeAba>
      <PainelDeAba id="envio">
        <EnvioDeEmail envio={envio} />
      </PainelDeAba>
    </Abas>
  );
}

function ModelosDeEmail({
  modelos,
  textos,
}: {
  modelos: ModeloDeEmailNaLista[];
  textos: Partial<Record<string, TextosDoEmail>>;
}) {
  const t = useTranslations("configuracoes.emails");
  const [editando, setEditando] = useState<string | null>(null);
  return (
    <section>
      <h2 className="text-text mb-1 flex items-center gap-2 text-base font-semibold">
        {t("titulo")}
        <Ajuda texto={t("ajudaModelos")} />
      </h2>
      <p className="text-muted mb-4 max-w-3xl text-sm">{t("explicacao")}</p>
      <div className="overflow-x-auto">
        {/* Larguras fixas: a tabela nunca passa da largura da tela (o texto quebra). */}
        <table className="w-full table-fixed text-sm">
          <colgroup>
            <col className="w-[30%]" />
            <col className="w-[22%]" />
            <col className="w-[34%]" />
            <col className="w-[14%]" />
          </colgroup>
          <thead>
            <tr className="border-border text-muted border-b text-left">
              <th className="py-2 pr-3 font-medium">{t("colEmail")}</th>
              <th className="py-2 pr-3 font-medium">{t("colQuem")}</th>
              <th className="py-2 pr-3 font-medium">{t("colQuando")}</th>
              <th className="py-2 font-medium">{t("colOrigem")}</th>
            </tr>
          </thead>
          <tbody className="divide-border divide-y">
            {modelos.map((m) => (
              <Fragment key={m.tipo}>
                <tr className="align-top">
                  <td className="text-text py-2 pr-3 font-medium">
                    {t(`tipos.${m.tipo}.nome`)}
                    {textos[m.tipo] && (
                      <span className="bg-primary-soft text-primary ml-2 rounded px-2 py-0.5 text-xs font-medium">
                        {t("personalizado")}
                      </span>
                    )}
                    {/* Ações logo abaixo do nome: sempre à vista, mesmo em tela estreita. */}
                    <div className="mt-1 flex flex-wrap gap-x-3 font-normal">
                      <BotaoDePreviaDeEmail rotulo={t("ver")} carregar={() => previaDoModeloAcao(m.tipo)} />
                      <button
                        type="button"
                        className="text-primary text-sm font-medium"
                        onClick={() => setEditando((x) => (x === m.tipo ? null : m.tipo))}
                      >
                        {t("personalizar")}
                      </button>
                    </div>
                  </td>
                  <td className="text-text py-2 pr-3">{t(`tipos.${m.tipo}.quem`)}</td>
                  <td className="text-muted py-2 pr-3">{t(`tipos.${m.tipo}.quando`)}</td>
                  <td className="text-text py-2">{t(`origem.${m.origem}`)}</td>
                </tr>
                {editando === m.tipo && (
                  <tr>
                    <td colSpan={4} className="bg-primary-soft/40 p-3">
                      <EditorDeTextos
                        tipo={m.tipo}
                        atuais={textos[m.tipo]}
                        fechar={() => setEditando(null)}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function EditorDeTextos({
  tipo,
  atuais,
  fechar,
}: {
  tipo: string;
  atuais: TextosDoEmail | undefined;
  fechar: () => void;
}) {
  const t = useTranslations("configuracoes.emails.editor");
  const router = useRouter();
  const [introducao, setIntroducao] = useState(atuais?.introducao ?? "");
  const [assinatura, setAssinatura] = useState(atuais?.assinatura ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const salvar = async (dados: { introducao: string; assinatura: string }) => {
    setOcupado(true);
    setErro(null);
    const r = await salvarTextosDoEmailAcao(tipo, dados);
    setOcupado(false);
    if (r.erro) return setErro(r.erro);
    router.refresh();
    fechar();
  };
  const caixa = (nome: "introducao" | "assinatura", valor: string, mudar: (v: string) => void) => (
    <label className="block">
      <span className="text-text mb-1 block text-sm font-medium">{t(nome)}</span>
      <span className="text-muted mb-1 block text-xs">{t(`${nome}Dica`)}</span>
      <textarea
        value={valor}
        onChange={(e) => mudar(e.target.value)}
        maxLength={LIMITE[nome]}
        rows={nome === "introducao" ? 4 : 3}
        className="border-border bg-surface text-text w-full rounded-md border px-3 py-2 text-sm"
      />
      <span className="text-muted block text-right text-xs">
        {t("contador", { n: valor.length, max: LIMITE[nome] })}
      </span>
    </label>
  );
  return (
    <div className="max-w-3xl space-y-3">
      <p className="text-muted text-xs">{t("explicacao")}</p>
      {caixa("introducao", introducao, setIntroducao)}
      {caixa("assinatura", assinatura, setAssinatura)}
      {erro && <Aviso>{erro}</Aviso>}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={ocupado}
          className={botaoPrimario}
          onClick={() => salvar({ introducao, assinatura })}
        >
          {t("salvar")}
        </button>
        <BotaoDePreviaDeEmail
          rotulo={t("previa")}
          carregar={() => previaComTextosAcao(tipo, { introducao, assinatura })}
        />
        {atuais && (
          <button
            type="button"
            disabled={ocupado}
            className={botao}
            onClick={() => window.confirm(t("confirmarPadrao")) && salvar({ introducao: "", assinatura: "" })}
          >
            {t("voltarAoPadrao")}
          </button>
        )}
        <button type="button" className="text-muted text-sm" onClick={fechar}>
          {t("fechar")}
        </button>
      </div>
    </div>
  );
}

function EnvioDeEmail({ envio }: { envio: EnvioDoTenant }) {
  const t = useTranslations("configuracoes.emails.envio");
  const router = useRouter();
  const p = envio.proprio;
  const [dominio, setDominio] = useState(p?.dominio ?? "");
  const [endereco, setEndereco] = useState(p?.endereco ?? "nao-responda");
  const [nome, setNome] = useState(p?.nome ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const rodar = async (acao: () => Promise<{ erro?: string; verificado?: boolean }>, ok?: string) => {
    setOcupado(true);
    setErro(null);
    setAviso(null);
    const r = await comConfirmacao(acao);
    setOcupado(false);
    if (r.erro) return setErro(r.erro);
    if (r.verificado === false) setAviso(t("aindaNao"));
    else if (ok) setAviso(ok);
    router.refresh();
  };
  const atual =
    p?.situacao === "verificado"
      ? `"${p.nome ?? t("nomeDoEscritorio")}" <${p.endereco}@${p.dominio}>`
      : envio.padrao;
  return (
    <section className="max-w-3xl space-y-6">
      <div>
        <h2 className="text-text mb-1 text-base font-semibold">{t("titulo")}</h2>
        <p className="text-muted text-sm">{t("servico", { servico: t(`servicos.${envio.servico}`) })}</p>
        <p className="text-text mt-2 text-sm">
          {t("remetenteAtual")} <span className="font-mono">{atual}</span>
        </p>
      </div>

      <div>
        <h3 className="text-text mb-1 flex items-center gap-2 text-sm font-semibold">
          {t("proprioTitulo")}
          <Ajuda texto={t("ajudaDns")} />
        </h3>
        <p className="text-muted mb-3 text-sm">{t("proprioExplica")}</p>
        {envio.simulado && <p className="text-warning mb-3 text-xs">{t("simulado")}</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="text-text mb-1 block text-sm font-medium">{t("endereco")}</span>
            <input
              value={endereco}
              onChange={(e) => setEndereco(e.target.value)}
              className="border-border bg-surface text-text w-full rounded-md border px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-text mb-1 block text-sm font-medium">{t("dominio")}</span>
            <input
              value={dominio}
              placeholder="escritorio.com.br"
              onChange={(e) => setDominio(e.target.value)}
              className="border-border bg-surface text-text w-full rounded-md border px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-text mb-1 block text-sm font-medium">{t("nome")}</span>
            <input
              value={nome}
              placeholder={t("nomeDoEscritorio")}
              onChange={(e) => setNome(e.target.value)}
              className="border-border bg-surface text-text w-full rounded-md border px-3 py-2 text-sm"
            />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={ocupado}
            className={botaoPrimario}
            onClick={() => rodar(() => configurarRemetenteAcao({ dominio, endereco, nome }), t("salvo"))}
          >
            {p ? t("atualizar") : t("configurar")}
          </button>
          {p && (
            <button
              type="button"
              disabled={ocupado}
              className={botao}
              onClick={() => window.confirm(t("confirmarRemover")) && rodar(() => removerRemetenteAcao())}
            >
              {t("remover")}
            </button>
          )}
        </div>
      </div>

      {p && (
        <div>
          <h3 className="text-text mb-1 text-sm font-semibold">
            {t("situacao")}{" "}
            <span className={p.situacao === "verificado" ? "text-success" : "text-warning"}>
              {t(`situacoes.${p.situacao}`)}
            </span>
          </h3>
          <p className="text-muted mb-3 text-sm">{t("registrosExplica", { dominio: p.dominio })}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-border text-muted border-b text-left">
                  <th className="py-2 pr-3 font-medium">{t("colTipo")}</th>
                  <th className="py-2 pr-3 font-medium">{t("colNome")}</th>
                  <th className="py-2 pr-3 font-medium">{t("colValor")}</th>
                  <th className="py-2 font-medium">{t("colFinalidade")}</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {p.registros.map((r) => (
                  <tr key={r.nome + r.valor}>
                    <td className="py-2 pr-3">{r.tipo}</td>
                    <td className="py-2 pr-3 font-mono break-all">
                      <Copiavel texto={r.nome} />
                    </td>
                    <td className="py-2 pr-3 font-mono break-all">
                      <Copiavel texto={r.valor} />
                    </td>
                    <td className="text-muted py-2">{t(`finalidades.${r.finalidade}`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {p.situacao !== "verificado" && (
            <button
              type="button"
              disabled={ocupado}
              className={`${botaoPrimario} mt-3`}
              onClick={() => rodar(() => verificarRemetenteAcao(), t("verificadoOk"))}
            >
              {t("verificar")}
            </button>
          )}
        </div>
      )}
      {erro && <Aviso>{erro}</Aviso>}
      {aviso && <Aviso tipo="ok">{aviso}</Aviso>}
    </section>
  );
}

function Copiavel({ texto }: { texto: string }) {
  const t = useTranslations("configuracoes.emails.envio");
  const [copiado, setCopiado] = useState(false);
  return (
    <span className="inline-flex items-start gap-2">
      <span>{texto}</span>
      <button
        type="button"
        className="text-primary shrink-0 font-sans font-medium"
        onClick={async () => {
          await navigator.clipboard.writeText(texto);
          setCopiado(true);
          setTimeout(() => setCopiado(false), 1500);
        }}
      >
        {copiado ? t("copiado") : t("copiar")}
      </button>
    </span>
  );
}
