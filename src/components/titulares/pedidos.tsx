"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  atenderPedidoDoTitularAcao,
  previaDoAtendimentoAcao,
  recusarPedidoDoTitularAcao,
  registrarPedidoDoTitularAcao,
} from "@/app/acoes/titulares";
import { comConfirmacao } from "@/components/acesso/confirmacao-recente";
import { Aviso, Etiqueta, estiloTabela } from "@/components/ui/basicos";
import { CANAIS_DO_TITULAR } from "@/config/titulares";
import type { PreviaDoAtendimento, PedidoDoTitular } from "@/server/services/titulares";

const campo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-2 text-sm outline-none";
const dataBr = (d: string) => d.split("-").reverse().join("/");

/** Formulário de registro do pedido, na tela da pessoa. */
export function FormNovoPedidoDoTitular({ pessoaId, hoje }: { pessoaId: string; hoje: string }) {
  const t = useTranslations("titulares");
  const router = useRouter();
  const [data, setData] = useState(hoje);
  const [canal, setCanal] = useState<string>(CANAIS_DO_TITULAR[0]);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pendente, iniciar] = useTransition();
  return (
    <form
      className="border-border max-w-md space-y-3 rounded-xl border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        iniciar(async () => {
          const r = await registrarPedidoDoTitularAcao({
            pessoaId,
            recebidoEm: data,
            canal: canal as (typeof CANAIS_DO_TITULAR)[number],
          });
          setOk(!r.erro);
          setErro(r.erro ?? null);
          if (!r.erro) router.refresh();
        });
      }}
    >
      <h3 className="text-text text-sm font-semibold">{t("novo.titulo")}</h3>
      <p className="text-muted text-xs">{t("novo.ajuda")}</p>
      <label className="block text-sm">
        <span className="text-text mb-1 block font-medium">{t("novo.data")}</span>
        <input
          type="date"
          required
          max={hoje}
          value={data}
          onChange={(e) => setData(e.target.value)}
          className={campo}
        />
      </label>
      <label className="block text-sm">
        <span className="text-text mb-1 block font-medium">{t("novo.canal")}</span>
        <select value={canal} onChange={(e) => setCanal(e.target.value)} className={campo}>
          {CANAIS_DO_TITULAR.map((c) => (
            <option key={c} value={c}>
              {t(`canais.${c}`)}
            </option>
          ))}
        </select>
      </label>
      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{t("novo.registrado")}</Aviso>}
      <button
        disabled={pendente}
        className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60"
      >
        {pendente ? t("novo.registrando") : t("novo.registrar")}
      </button>
    </form>
  );
}

function TextoDoPrazo({ p }: { p: PedidoDoTitular }) {
  const t = useTranslations("titulares.prazo");
  if (p.diasRestantes === null)
    return <span className="text-muted text-xs">{t("ate", { data: dataBr(p.prazoEm) })}</span>;
  const cor = p.alerta === "vencido" ? "text-danger" : p.alerta === "perto" ? "text-warning" : "text-muted";
  const texto =
    p.diasRestantes < 0
      ? t("vencido", { dias: -p.diasRestantes })
      : p.diasRestantes === 0
        ? t("hoje")
        : t("faltam", { dias: p.diasRestantes });
  return (
    <span className={`${cor} block text-xs ${p.alerta ? "font-semibold" : ""}`}>
      {t("ate", { data: dataBr(p.prazoEm) })} ({texto})
    </span>
  );
}

const tomDaSituacao = {
  recebido: "primaria",
  atendido: "sucesso",
  atendido_com_excecoes: "sucesso",
  recusado: "neutra",
} as const;

/** Atender: mostra o que será feito e só executa com o nome do titular digitado. */
function PainelDeAtendimento({ pedido, aoFechar }: { pedido: PedidoDoTitular; aoFechar: () => void }) {
  const t = useTranslations("titulares");
  const router = useRouter();
  const [previa, setPrevia] = useState<PreviaDoAtendimento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [feito, setFeito] = useState<number | null>(null);
  const [pendente, iniciar] = useTransition();
  useEffect(() => {
    let ativo = true;
    previaDoAtendimentoAcao(pedido.id).then((r) => {
      if (!ativo) return;
      if ("erro" in r) setErro(r.erro);
      else setPrevia(r.previa);
    });
    return () => {
      ativo = false;
    };
  }, [pedido.id]);
  if (feito !== null)
    return (
      <div className="space-y-2">
        <Aviso tipo="ok">{t("atender.feito", { n: feito })}</Aviso>
      </div>
    );
  return (
    <div className="border-danger/40 space-y-3 rounded-xl border p-4 text-sm">
      <h3 className="text-text font-semibold">{t("atender.titulo")}</h3>
      {!previa && !erro && <p className="text-muted">{t("atender.carregando")}</p>}
      {previa && (
        <>
          <p className="text-danger font-medium">{t("atender.irreversivel", { n: previa.proximoNumero })}</p>
          <p className="text-text">
            {t("atender.apagados", {
              anexos: previa.anexosApagados,
              contas: previa.contasApagadas,
              vinculos: previa.vinculosApagados,
            })}
          </p>
          {previa.excecoes.length === 0 ? (
            <p className="text-muted">{t("atender.nenhumaExcecao")}</p>
          ) : (
            <div>
              <p className="text-text font-medium">{t("atender.mantidos")}</p>
              <ul className="text-muted list-disc space-y-1 pl-5 text-xs">
                {previa.excecoes.map((e) => (
                  <li key={e.tipo}>{t(`excecoes.${e.tipo}`, { quantidade: e.quantidade })}</li>
                ))}
              </ul>
            </div>
          )}
          {previa.avisos.map((a) => (
            <Aviso key={a}>{t(`avisos.${a}`)}</Aviso>
          ))}
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              iniciar(async () => {
                const r = await comConfirmacao(() => atenderPedidoDoTitularAcao(pedido.id, nome));
                if ("erro" in r && r.erro) return setErro(r.erro);
                setErro(null);
                setFeito(r.numero ?? 0);
                router.refresh();
              });
            }}
          >
            <label className="block">
              <span className="text-text mb-1 block font-medium">{t("atender.confirmar")}</span>
              <input
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                autoComplete="off"
                placeholder={t("atender.nome")}
                aria-label={t("atender.nome")}
                className={campo}
              />
              <span className="text-muted mt-1 block text-xs">{pedido.titular}</span>
            </label>
            <div className="flex gap-2">
              <button
                disabled={pendente || !nome.trim()}
                className="border-danger text-danger rounded-md border px-3 py-1.5 text-sm font-medium disabled:opacity-60"
              >
                {pendente ? t("atender.executando") : t("atender.executar")}
              </button>
              <button type="button" onClick={aoFechar} className="text-muted px-3 py-1.5 text-sm">
                {t("atender.cancelar")}
              </button>
            </div>
          </form>
        </>
      )}
      {erro && <Aviso>{erro}</Aviso>}
      {!previa && erro && (
        <button type="button" onClick={aoFechar} className="text-muted text-sm">
          {t("atender.cancelar")}
        </button>
      )}
    </div>
  );
}

function PainelDeRecusa({ pedido, aoFechar }: { pedido: PedidoDoTitular; aoFechar: () => void }) {
  const t = useTranslations("titulares");
  const router = useRouter();
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  return (
    <form
      className="border-border space-y-2 rounded-xl border p-4 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        iniciar(async () => {
          const r = await recusarPedidoDoTitularAcao(pedido.id, motivo);
          if (r.erro) return setErro(r.erro);
          router.refresh();
        });
      }}
    >
      <h3 className="text-text font-semibold">{t("recusar.titulo")}</h3>
      <p className="text-muted text-xs">{t("recusar.ajuda")}</p>
      <textarea
        value={motivo}
        onChange={(e) => setMotivo(e.target.value)}
        rows={3}
        maxLength={1000}
        aria-label={t("recusar.motivo")}
        className={campo}
      />
      {erro && <Aviso>{erro}</Aviso>}
      <div className="flex gap-2">
        <button
          disabled={pendente}
          className="border-primary text-primary rounded-md border px-3 py-1.5 text-sm font-medium disabled:opacity-60"
        >
          {t("recusar.executar")}
        </button>
        <button type="button" onClick={aoFechar} className="text-muted px-3 py-1.5 text-sm">
          {t("atender.cancelar")}
        </button>
      </div>
    </form>
  );
}

/** Lista dos pedidos, com atender e recusar nos que estão abertos. */
export function ListaDePedidosDoTitular({
  pedidos,
  comLinkParaPessoa = true,
}: {
  pedidos: PedidoDoTitular[];
  comLinkParaPessoa?: boolean;
}) {
  const t = useTranslations("titulares");
  const [aberto, setAberto] = useState<{ id: string; modo: "atender" | "recusar" } | null>(null);
  if (pedidos.length === 0) return <p className="text-muted text-sm">{t("vazio")}</p>;
  const emAberto = pedidos.filter((p) => p.situacao === "recebido");
  const comAlerta = emAberto.filter((p) => p.alerta).length;
  return (
    <div>
      {emAberto.length > 0 && (
        <p className={`mb-3 text-sm ${comAlerta ? "text-warning font-medium" : "text-muted"}`}>
          {t("alertaAbertos", { n: emAberto.length, alerta: comAlerta })}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className={estiloTabela.tabela}>
          <thead className={estiloTabela.cabecalho}>
            <tr>
              <th className={estiloTabela.th}>{t("colTitular")}</th>
              <th className={estiloTabela.th}>{t("colRecebido")}</th>
              <th className={estiloTabela.th}>{t("colPrazo")}</th>
              <th className={estiloTabela.th}>{t("colSituacao")}</th>
              <th className={estiloTabela.th}>{t("colAcoes")}</th>
            </tr>
          </thead>
          <tbody>
            {pedidos.map((p) => (
              <tr key={p.id} className={`${estiloTabela.linha} align-top`}>
                <td className={estiloTabela.td}>
                  {comLinkParaPessoa && p.pessoaId ? (
                    <Link href={`/pessoas/${p.pessoaId}?aba=lgpd`} className="text-primary font-medium">
                      {p.titular}
                    </Link>
                  ) : (
                    <span className="text-text font-medium">{p.titular}</span>
                  )}
                  {p.numeroTitular === null && (
                    <span className="text-muted block text-xs">{t("naoAnonimizado")}</span>
                  )}
                </td>
                <td className={estiloTabela.td}>
                  {dataBr(p.recebidoEm)}
                  <span className="text-muted block text-xs">{t(`canais.${p.canal}`)}</span>
                </td>
                <td className={estiloTabela.td}>
                  <TextoDoPrazo p={p} />
                </td>
                <td className={estiloTabela.td}>
                  <Etiqueta tom={tomDaSituacao[p.situacao]}>{t(`situacoes.${p.situacao}`)}</Etiqueta>
                  {p.motivoRecusa && (
                    <span className="text-muted mt-1 block text-xs">
                      {t("motivoRecusa", { motivo: p.motivoRecusa })}
                    </span>
                  )}
                  {p.excecoes.length > 0 && (
                    <ul className="text-muted mt-1 list-disc space-y-1 pl-4 text-xs">
                      {p.excecoes.map((e) => (
                        <li key={e.tipo}>{t(`excecoes.${e.tipo}`, { quantidade: e.quantidade })}</li>
                      ))}
                    </ul>
                  )}
                  {p.avisos.map((a) => (
                    <span key={a} className="text-warning mt-1 block text-xs">
                      {t(`avisos.${a}`)}
                    </span>
                  ))}
                </td>
                <td className={estiloTabela.td}>
                  {p.situacao === "recebido" && p.pessoaId && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setAberto({ id: p.id, modo: "atender" })}
                        className="border-danger text-danger rounded-md border px-3 py-1 text-xs font-medium"
                      >
                        {t("atender.botao")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setAberto({ id: p.id, modo: "recusar" })}
                        className="border-primary text-primary rounded-md border px-3 py-1 text-xs font-medium"
                      >
                        {t("recusar.botao")}
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {aberto &&
        (() => {
          const p = pedidos.find((x) => x.id === aberto.id);
          if (!p) return null;
          return (
            <div className="mt-4 max-w-2xl">
              {aberto.modo === "atender" ? (
                <PainelDeAtendimento pedido={p} aoFechar={() => setAberto(null)} />
              ) : (
                <PainelDeRecusa pedido={p} aoFechar={() => setAberto(null)} />
              )}
            </div>
          );
        })()}
    </div>
  );
}
