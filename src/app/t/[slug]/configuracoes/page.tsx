import { EsqueletoDeTela } from "@/components/ui/esqueletos";
import { connection } from "next/server";
import { FormRedeDoEscritorio } from "@/components/cadastros/rede-do-escritorio";
import { redeDoEscritorio } from "@/server/services/rede-do-escritorio";
import { ipDoPedido } from "@/server/services/limite-de-uso";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { obterAcesso } from "@/server/services/acesso";
import { listarPapeis, listarTiposDeVinculo, perfisDeDeal } from "@/server/services/cadastros";
import { listarEtapasPadrao } from "@/server/services/etapas";
import { listarDocumentosPadrao } from "@/server/services/etapas-documentos";
import { listarCategorias } from "@/server/services/documentos";
import { listarTiposDeOperacao } from "@/server/services/negocios";
import { listarFontes, obterPrioridades } from "@/server/services/pedidos";
import { FormPrioridades, TabelaDeFontes } from "@/components/pedidos/configuracoes";
import {
  hojeEmSaoPaulo,
  obterDiasDeAviso,
  obterDiasDeAvisoDoPrazo,
  obterDiasDeLembreteDeTarefa,
  obterDiasDeCompradoraParada,
  obterHorasDeExclusaoDeVersao,
} from "@/server/services/negocios-andamento";
import { FormPainelPrincipal } from "@/components/cadastros/painel-principal";
import { EmailsDoEscritorio } from "@/components/cadastros/emails-do-escritorio";
import { modelosDeEmail } from "@/server/services/emails";
import { envioDoTenant, personalizacoesDeEmail } from "@/server/services/emails-personalizados";
import { GatilhosDeTarefas } from "@/components/cadastros/gatilhos";
import { estaLigada } from "@/config/funcionalidades";
import { telaDeTemplates } from "@/server/services/templates";
import { PainelDeTemplates } from "@/components/templates/lista";
import { pode } from "@/server/services/permissoes/verificador";
import { EstruturaDoTenant } from "@/components/acesso/cabecalho";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { FormConfiguracoes } from "@/components/negocios/andamento";
import { obterHorasDoResumo } from "@/server/services/mensagens";
import { obterMinutosDaConfirmacao } from "@/server/services/confirmacao-recente";
import {
  DocumentosPadraoDasEtapas,
  TabelaDeEtapas,
  TabelaDePapeis,
  TabelaDeTipos,
} from "@/components/cadastros/configuracoes";
import { Abas, PainelDeAba } from "@/components/ui/abas";
import { PainelDeIdentidade } from "@/components/identidade/painel";
import { BlocoDoMcp, PainelDeChaves } from "@/components/chaves/painel";
import { PainelDeIa } from "@/components/cadastros/inteligencia-artificial";
import { configuracaoDaIa } from "@/server/services/assistente-ia";
import { PainelDeAssinatura } from "@/components/cadastros/assinatura-eletronica";
import { configuracaoDaAssinatura } from "@/server/services/assinaturas";
import { Cartao, Titulo } from "@/components/ui/basicos";
import { alertasDosPedidosDoTitular, listarPedidosDoTitular } from "@/server/services/titulares";
import { ListaDePedidosDoTitular } from "@/components/titulares/pedidos";

/**
 * Configurações do tenant: regras gerais (administradores) e cadastros
 * auxiliares (permissão "Cadastros gerais"), em abas por assunto.
 */
async function Painel({
  aba,
  secao,
}: {
  aba: Promise<string | undefined>;
  secao: Promise<string | undefined>;
}) {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "tenant") redirect("/entrar");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  const verCadastros = await pode(acesso, "cadastros", "ver");
  // "Pedidos de titulares (LGPD)": administradores e quem tem "Empresas e pessoas × atender titular".
  const atenderTitular = await pode(acesso, "empresas", "atenderTitular");
  if (!acesso.administrador && !verCadastros && !atenderTitular) notFound();
  const t = await getTranslations("configuracoes");
  const tTitulares = await getTranslations("titulares");
  const [pedidosDeTitulares, alertaDeTitulares] = atenderTitular
    ? await Promise.all([listarPedidosDoTitular(acesso), alertasDosPedidosDoTitular(acesso)])
    : [[], { abertos: 0, comAlerta: 0 }];
  const [podeCriar, podeEditar, podeExcluir] = await Promise.all([
    pode(acesso, "cadastros", "criar"),
    pode(acesso, "cadastros", "editar"),
    pode(acesso, "cadastros", "excluir"),
  ]);
  const documentosPadrao = verCadastros
    ? await listarDocumentosPadrao(acesso)
    : { documentos: [], templates: [] };
  const [
    dias,
    papeis,
    perfis,
    vinculos,
    operacoes,
    etapas,
    categorias,
    diasTarefa,
    horasResumo,
    diasPrazo,
    fontes,
    prioridades,
    templates,
    diasParada,
    horasExclusao,
    configIa,
    configAssinatura,
    minutosConfirmacao,
  ] = await Promise.all([
    acesso.administrador ? obterDiasDeAviso(acesso) : null,
    verCadastros ? listarPapeis(acesso) : [],
    verCadastros ? perfisDeDeal(acesso) : [],
    verCadastros ? listarTiposDeVinculo(acesso) : [],
    verCadastros ? listarTiposDeOperacao(acesso) : [],
    verCadastros ? listarEtapasPadrao(acesso) : [],
    verCadastros ? listarCategorias(acesso) : [],
    acesso.administrador ? obterDiasDeLembreteDeTarefa(acesso) : [],
    acesso.administrador ? obterHorasDoResumo(acesso) : 1,
    acesso.administrador ? obterDiasDeAvisoDoPrazo(acesso) : 7,
    verCadastros ? listarFontes(acesso) : [],
    verCadastros ? obterPrioridades(acesso) : [],
    verCadastros && estaLigada("templatesDocx") ? telaDeTemplates(acesso) : null,
    acesso.administrador ? obterDiasDeCompradoraParada(acesso) : 30,
    acesso.administrador ? obterHorasDeExclusaoDeVersao(acesso) : 24,
    acesso.administrador ? configuracaoDaIa(acesso) : null,
    acesso.administrador ? configuracaoDaAssinatura(acesso) : null,
    acesso.administrador ? obterMinutosDaConfirmacao(acesso) : 5,
  ]);
  const tt = await getTranslations("templates");
  const comTemplates = templates && !("erro" in templates) ? templates : null;
  // Abas verticais em dois grupos (assunto), em ordem alfabética dentro de cada grupo.
  const porNome = (x: { rotulo: string }, y: { rotulo: string }) => x.rotulo.localeCompare(y.rotulo, "pt-BR");
  const abaDeTitulares = atenderTitular
    ? [
        {
          id: "titulares",
          rotulo: alertaDeTitulares.comAlerta
            ? tTitulares("abaComAlerta", { n: alertaDeTitulares.comAlerta })
            : tTitulares("aba"),
        },
      ]
    : [];
  const doTenant = acesso.administrador
    ? [
        { id: "geral", rotulo: t("abaGeral") },
        { id: "painel", rotulo: t("abaPainel") },
        { id: "emails", rotulo: t("abaEmails") },
        { id: "identidade", rotulo: t("abaIdentidade") },
        { id: "chaves", rotulo: t("abaChaves") },
        { id: "rede", rotulo: t("abaRede") },
        { id: "assinatura", rotulo: t("abaAssinatura") },
        ...(estaLigada("gatilhosDeTarefas") ? [{ id: "gatilhos", rotulo: t("abaGatilhos") }] : []),
        ...abaDeTitulares,
      ].sort(porNome)
    : abaDeTitulares;
  const cadastros = verCadastros
    ? [
        { id: "papeis", rotulo: t("abaPapeis") },
        { id: "vinculos", rotulo: t("abaVinculos") },
        { id: "operacoes", rotulo: t("abaOperacoes") },
        { id: "etapas", rotulo: t("abaEtapas") },
        // "Documentos" (2026-11-29): categorias, templates e fontes numa aba só, com seções.
        { id: "documentos", rotulo: t("abaDocumentos") },
        { id: "prioridades", rotulo: t("abaPrioridades") },
      ].sort(porNome)
    : [];
  const abas = [
    ...doTenant.map((a) => ({ ...a, grupo: t("grupoTenant") })),
    ...cadastros.map((a) => ({ ...a, grupo: t("grupoCadastros") })),
  ];
  // "APIs e IA" (2026-11-29): APIs e "IA e MCP" numa aba só, com duas seções; ?aba=ia ainda funciona.
  const pedidaOriginal = await aba;
  // Endereços antigos continuam funcionando (?aba=categorias, fontes, templates, ia).
  const antigas: Record<string, string> = {
    ia: "chaves",
    categorias: "documentos",
    fontes: "documentos",
    templates: "documentos",
  };
  const pedida = (pedidaOriginal && antigas[pedidaOriginal]) || pedidaOriginal;
  const secaoInicial = pedidaOriginal && antigas[pedidaOriginal] ? pedidaOriginal : await secao;
  const abaInicial = abas.some((a) => a.id === pedida)
    ? pedida
    : acesso.administrador
      ? "geral"
      : abas[0]?.id;
  const permissoes = { podeCriar, podeEditar, podeExcluir };
  return (
    <EstruturaDoTenant acesso={acesso}>
      <main className="flex flex-1 items-start justify-start px-4 py-6 sm:px-6">
        <Cartao largura="max-w-[1600px]">
          <Titulo sobre={t("sobre")} ajuda={t("ajuda")}>
            {t("titulo")}
          </Titulo>
          <Abas vertical inicial={abaInicial} abas={abas}>
            {dias && (
              <PainelDeAba id="geral">
                <FormConfiguracoes
                  dias={dias}
                  diasTarefa={diasTarefa}
                  horasResumo={horasResumo}
                  diasParada={diasParada}
                  horasExclusao={horasExclusao}
                  minutosConfirmacao={minutosConfirmacao}
                />
              </PainelDeAba>
            )}
            {dias && (
              <PainelDeAba id="painel">
                <FormPainelPrincipal dias={diasPrazo} hoje={hojeEmSaoPaulo()} />
              </PainelDeAba>
            )}
            {acesso.administrador && (
              <PainelDeAba id="emails">
                <EmailsDoEscritorio
                  modelos={modelosDeEmail(acesso)}
                  textos={await personalizacoesDeEmail(acesso)}
                  envio={await envioDoTenant(acesso)}
                />
              </PainelDeAba>
            )}
            {verCadastros && (
              <>
                <PainelDeAba id="papeis">
                  <TabelaDePapeis papeis={papeis} perfis={perfis} {...permissoes} />
                </PainelDeAba>
                <PainelDeAba id="vinculos">
                  <TabelaDeTipos tipos={vinculos} qual="vinculo" {...permissoes} />
                </PainelDeAba>
                <PainelDeAba id="operacoes">
                  <TabelaDeTipos tipos={operacoes} qual="operacao" {...permissoes} />
                </PainelDeAba>
                <PainelDeAba id="etapas">
                  <TabelaDeEtapas etapas={etapas} {...permissoes} />
                  <DocumentosPadraoDasEtapas etapas={etapas} {...documentosPadrao} {...permissoes} />
                </PainelDeAba>
                <PainelDeAba id="prioridades">
                  <FormPrioridades prioridades={prioridades} podeEditar={podeEditar} />
                </PainelDeAba>
                <PainelDeAba id="documentos">
                  <Abas
                    parametro="secao"
                    inicial={secaoInicial}
                    abas={[
                      { id: "categorias", rotulo: t("abaCategorias") },
                      ...(comTemplates ? [{ id: "templates", rotulo: tt("titulo") }] : []),
                      { id: "fontes", rotulo: t("abaFontes") },
                    ]}
                  >
                    <PainelDeAba id="categorias">
                      <TabelaDeTipos
                        tipos={categorias.map((c) => ({ ...c, comPercentual: c.semNda }))}
                        qual="categoria"
                        {...permissoes}
                      />
                    </PainelDeAba>
                    {comTemplates && (
                      <PainelDeAba id="templates">
                        <PainelDeTemplates tela={comTemplates} {...permissoes} />
                      </PainelDeAba>
                    )}
                    <PainelDeAba id="fontes">
                      <TabelaDeFontes fontes={fontes} {...permissoes} />
                    </PainelDeAba>
                  </Abas>
                </PainelDeAba>
              </>
            )}
            {atenderTitular && (
              <PainelDeAba id="titulares">
                <h2 className="text-text mb-1 text-base font-semibold">{tTitulares("titulo")}</h2>
                <p className="text-muted mb-4 max-w-3xl text-sm">{tTitulares("ajuda")}</p>
                <ListaDePedidosDoTitular pedidos={pedidosDeTitulares} />
              </PainelDeAba>
            )}
            {acesso.administrador && (
              <>
                <PainelDeAba id="rede">
                  <FormRedeDoEscritorio
                    dados={await redeDoEscritorio(acesso, ipDoPedido(new Headers(await headers())))}
                  />
                </PainelDeAba>
                <PainelDeAba id="identidade">
                  <PainelDeIdentidade acesso={acesso} />
                </PainelDeAba>
                <PainelDeAba id="gatilhos">
                  <GatilhosDeTarefas />
                </PainelDeAba>
                {configAssinatura && (
                  <PainelDeAba id="assinatura">
                    <PainelDeAssinatura config={configAssinatura} />
                  </PainelDeAba>
                )}
                <PainelDeAba id="chaves">
                  <Abas
                    parametro="secao"
                    inicial={secaoInicial}
                    abas={[
                      { id: "apis", rotulo: t("secaoApis") },
                      { id: "ia", rotulo: t("secaoIa") },
                    ]}
                  >
                    <PainelDeAba id="apis">
                      <PainelDeChaves acesso={acesso} />
                    </PainelDeAba>
                    <PainelDeAba id="ia">
                      {configIa && <PainelDeIa config={configIa} />}
                      <BlocoDoMcp acesso={acesso} />
                    </PainelDeAba>
                  </Abas>
                </PainelDeAba>
              </>
            )}
          </Abas>
        </Cartao>
      </main>
    </EstruturaDoTenant>
  );
}

export default function Page({ searchParams }: PageProps<"/t/[slug]/configuracoes">) {
  return (
    <Suspense fallback={<EsqueletoDeTela />}>
      <Painel
        aba={searchParams.then((q) => (typeof q.aba === "string" ? q.aba : undefined))}
        secao={searchParams.then((q) => (typeof q.secao === "string" ? q.secao : undefined))}
      />
    </Suspense>
  );
}
