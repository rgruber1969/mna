"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { previaDoEnvioExternoAcao } from "@/app/acoes/emails";
import { BotaoDePreviaDeEmail } from "@/components/ui/previa-de-email";
import {
  aprovarEnvioExternoAcao,
  criarEnvioExternoAcao,
  recusarEnvioExternoAcao,
  revogarEnvioExternoAcao,
} from "@/app/acoes/envios-externos";
import { Aviso, estiloTabela } from "@/components/ui/basicos";
import type { EnviosDoNegocio } from "@/server/services/envios-externos";

const campo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-2 text-sm outline-none";

const corDaSituacao: Record<string, string> = {
  aguardando_aprovacao: "text-warning",
  enviado: "text-success",
  expirado: "text-muted",
  revogado: "text-danger",
  recusado: "text-danger",
};

/** Aba "Envios externos" do negócio: lista com situação e downloads, e o formulário "Enviar para fora". */
export function AbaDeEnviosExternos({
  dealId,
  dados,
  preSelecionadas,
}: {
  dealId: string;
  dados: EnviosDoNegocio;
  /** Versões já marcadas ao chegar do data room ou da gaveta de materiais. */
  preSelecionadas: string[];
}) {
  const t = useTranslations("envios");
  const formato = useFormatter();
  const router = useRouter();
  const [aberto, setAberto] = useState(preSelecionadas.length > 0 && dados.podeMontar);
  const [escolhidas, setEscolhidas] = useState<Set<string>>(
    new Set(preSelecionadas.filter((id) => dados.opcoes.some((o) => o.versaoId === id))),
  );
  // Chegou com versões marcadas (data room ou materiais): mostra só elas, para não
  // confundir; "Mostrar outras versões" abre a lista completa.
  // (a lista fica fixa nas que vieram marcadas: desmarcar uma não a esconde)
  const [soMarcadas, setSoMarcadas] = useState(escolhidas.size > 0);
  // As marcadas em Documentos vêm primeiro; "Mostrar outras versões" põe as demais abaixo delas.
  const marcadasAntes = dados.opcoes.filter((o) => preSelecionadas.includes(o.versaoId));
  const opcoesVisiveis = soMarcadas
    ? marcadasAntes
    : [...marcadasAntes, ...dados.opcoes.filter((o) => !preSelecionadas.includes(o.versaoId))];
  const [pedidos, setPedidos] = useState<Set<string>>(new Set());
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [prazo, setPrazo] = useState("7");
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();

  const data = (iso: string) => formato.dateTime(new Date(iso), { dateStyle: "short", timeStyle: "short" });
  const executar = (fn: () => Promise<{ erro?: string }>, sucesso: string, confirmar?: string) => {
    if (confirmar && !window.confirm(confirmar)) return;
    iniciar(async () => {
      const r = await fn();
      if (r.erro) {
        setOk(null);
        return setErro(r.erro);
      }
      setErro(null);
      setOk(sucesso);
      router.refresh();
    });
  };
  const alternar = (id: string) =>
    setEscolhidas((x) => {
      const n = new Set(x);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted max-w-2xl text-sm">{t("ajuda")}</p>
        {dados.podeMontar && !dados.fechado && !aberto && (
          <button
            type="button"
            onClick={() => setAberto(true)}
            className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium"
          >
            {t("botao")}
          </button>
        )}
      </div>
      {dados.fechado && dados.podeMontar && <Aviso>{t("fechado")}</Aviso>}
      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}

      {aberto && (
        <form
          className="border-border mb-6 space-y-4 rounded-xl border p-4"
          onSubmit={(e) => {
            e.preventDefault();
            iniciar(async () => {
              const r = await criarEnvioExternoAcao(dealId, {
                versaoIds: [...escolhidas],
                pedidoIds: [...pedidos],
                nome,
                email,
                mensagem,
                prazoDias: Number(prazo),
              });
              if (r.erro) {
                setOk(null);
                return setErro(r.erro);
              }
              setErro(null);
              setOk(t("criado"));
              setAberto(false);
              setEscolhidas(new Set());
              setPedidos(new Set());
              setNome("");
              setEmail("");
              setMensagem("");
              router.refresh();
            });
          }}
        >
          <h3 className="text-text text-sm font-semibold">{t("novo")}</h3>
          <fieldset>
            <legend className="text-text mb-1 text-sm font-medium">{t("itens")}</legend>
            <p className="text-muted mb-2 text-xs">{t("itensAjuda")}</p>
            {dados.opcoes.length === 0 ? (
              <p className="text-muted text-sm">{t("semOpcoes")}</p>
            ) : (
              <ul className="border-border max-h-64 divide-y overflow-auto rounded-md border">
                {opcoesVisiveis.map((o) => (
                  <li key={o.versaoId}>
                    <label className="flex cursor-pointer items-start gap-3 px-3 py-2 text-sm">
                      <input
                        type="checkbox"
                        checked={escolhidas.has(o.versaoId)}
                        onChange={() => alternar(o.versaoId)}
                        className="mt-1"
                      />
                      <span className="text-text">
                        {o.titulo} <span className="text-muted">(v{o.numero})</span>
                        {o.material && <span className="text-muted ml-2 text-xs">{t("material")}</span>}
                        <span className="text-muted block text-xs">{o.nomeArquivo}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {soMarcadas && dados.opcoes.length > opcoesVisiveis.length && (
              <button
                type="button"
                onClick={() => setSoMarcadas(false)}
                className="text-primary mt-2 text-sm font-medium"
              >
                {t("mostrarOutras", { n: dados.opcoes.length - opcoesVisiveis.length })}
              </button>
            )}
          </fieldset>
          {dados.pedidos.length > 0 && (
            <fieldset>
              <legend className="text-text mb-1 text-sm font-medium">{t("pedidos")}</legend>
              <p className="text-muted mb-2 text-xs">{t("pedidosAjuda")}</p>
              <ul className="border-border max-h-48 divide-y overflow-auto rounded-md border">
                {dados.pedidos.map((o) => (
                  <li key={o.pedidoId}>
                    <label className="flex cursor-pointer items-start gap-3 px-3 py-2 text-sm">
                      <input
                        type="checkbox"
                        checked={pedidos.has(o.pedidoId)}
                        onChange={() =>
                          setPedidos((x) => {
                            const n = new Set(x);
                            if (n.has(o.pedidoId)) n.delete(o.pedidoId);
                            else n.add(o.pedidoId);
                            return n;
                          })
                        }
                        className="mt-1"
                      />
                      <span className="text-text">
                        {t("pedidoItem", { numero: o.numero, titulo: o.titulo })}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-text mb-1 block text-sm font-medium">{t("nome")}</span>
              <input
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                required
                maxLength={120}
                autoComplete="off"
                className={campo}
              />
            </label>
            <label className="block">
              <span className="text-text mb-1 block text-sm font-medium">{t("emailDoDestinatario")}</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                maxLength={200}
                autoComplete="off"
                className={campo}
              />
            </label>
          </div>
          <label className="block">
            <span className="text-text mb-1 block text-sm font-medium">{t("mensagem")}</span>
            <textarea
              value={mensagem}
              onChange={(e) => setMensagem(e.target.value)}
              maxLength={1000}
              rows={3}
              className={campo}
            />
          </label>
          <label className="block max-w-48">
            <span className="text-text mb-1 block text-sm font-medium">{t("prazo")}</span>
            <input
              type="number"
              min={1}
              max={30}
              value={prazo}
              onChange={(e) => setPrazo(e.target.value)}
              required
              className={campo}
            />
            <span className="text-muted mt-1 block text-xs">{t("prazoAjuda")}</span>
          </label>
          <div className="flex gap-2">
            <button
              type="submit"
              // Só pedido de documentos (sem versão) também vale (teste de 2026-12-19).
              disabled={pendente || escolhidas.size + pedidos.size === 0}
              className="bg-primary text-primary-foreground rounded-md px-4 py-2 text-sm font-medium disabled:opacity-60"
            >
              {pendente ? t("enviando") : t("enviarParaAprovar")}
            </button>
            <button
              type="button"
              onClick={() => setAberto(false)}
              className="border-border text-text rounded-md border px-4 py-2 text-sm"
            >
              {t("cancelar")}
            </button>
            <BotaoDePreviaDeEmail
              carregar={() =>
                previaDoEnvioExternoAcao(dealId, {
                  nome,
                  email,
                  itens: escolhidas.size + pedidos.size,
                  mensagem,
                  prazoDias: Number(prazo),
                })
              }
            />
          </div>
        </form>
      )}

      {dados.envios.length === 0 ? (
        <p className="text-muted text-sm">{t("vazio")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={estiloTabela.tabela}>
            <thead className={estiloTabela.cabecalho}>
              <tr>
                <th className={estiloTabela.th}>{t("colDestinatario")}</th>
                <th className={estiloTabela.th}>{t("colItens")}</th>
                <th className={estiloTabela.th}>{t("colSituacao")}</th>
                <th className={estiloTabela.th}>{t("colDownloads")}</th>
                <th className={estiloTabela.th}>{t("colAcoes")}</th>
              </tr>
            </thead>
            <tbody>
              {dados.envios.map((e) => (
                <tr key={e.id} className={estiloTabela.linha}>
                  <td className={estiloTabela.td}>
                    <span className="text-text block font-medium">{e.destinatarioNome}</span>
                    <span className="text-muted block text-xs">{e.destinatarioEmail}</span>
                    <span className="text-muted block text-xs">
                      {t("criadoPor", { nome: e.criadoPor ?? "—" })} · {data(e.criadoEm)}
                    </span>
                  </td>
                  <td className={estiloTabela.td}>
                    <ul className="space-y-0.5 text-xs">
                      {e.itens.map((i) => (
                        <li key={i.id} className="text-text">
                          {i.titulo}
                          {i.numero !== null ? ` (v${i.numero})` : ` (${t("planilhaDoPedido")})`}
                          {i.downloads > 0 && (
                            <span className="text-muted"> · {t("downloads", { n: i.downloads })}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className={estiloTabela.td}>
                    <span className={`font-medium ${corDaSituacao[e.situacao] ?? ""}`}>
                      {t(`situacoes.${e.situacao}` as never)}
                    </span>
                    {e.decididoPor && e.decididoEm && (
                      <span className="text-muted block text-xs">
                        {t("decididoPor", { nome: e.decididoPor, data: data(e.decididoEm) })}
                      </span>
                    )}
                    {e.expiraEm && (
                      <span className="text-muted block text-xs">
                        {t("validoAte", { data: data(e.expiraEm) })}
                      </span>
                    )}
                  </td>
                  <td className={estiloTabela.td}>
                    {e.downloads.length === 0 ? (
                      <span className="text-muted text-xs">{t("downloads", { n: 0 })}</span>
                    ) : (
                      <ul className="space-y-0.5 text-xs">
                        {e.downloads.map((d, i) => (
                          <li key={i} className="text-text">
                            {t("baixadoEm", { data: data(d.em) })}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className={estiloTabela.td}>
                    <div className="flex flex-wrap gap-2">
                      {e.podeDecidir && (
                        <>
                          <button
                            type="button"
                            disabled={pendente}
                            onClick={() =>
                              executar(
                                () => aprovarEnvioExternoAcao(e.id),
                                t("aprovado"),
                                t("confirmarAprovar"),
                              )
                            }
                            className="border-primary text-primary rounded-md border px-3 py-1 text-xs font-medium disabled:opacity-60"
                          >
                            {t("aprovar")}
                          </button>
                          <button
                            type="button"
                            disabled={pendente}
                            onClick={() =>
                              executar(
                                () => recusarEnvioExternoAcao(e.id),
                                t("recusado"),
                                t("confirmarRecusar"),
                              )
                            }
                            className="border-danger text-danger rounded-md border px-3 py-1 text-xs font-medium disabled:opacity-60"
                          >
                            {t("recusar")}
                          </button>
                        </>
                      )}
                      {e.podeRevogar && (
                        <button
                          type="button"
                          disabled={pendente}
                          onClick={() =>
                            executar(
                              () => revogarEnvioExternoAcao(e.id),
                              t("revogado"),
                              t("confirmarRevogar"),
                            )
                          }
                          className="border-danger text-danger rounded-md border px-3 py-1 text-xs font-medium disabled:opacity-60"
                        >
                          {t("revogar")}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
