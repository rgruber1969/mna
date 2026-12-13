import { formatarCnpj } from "@/config/documentos";
import { tradutor } from "@/i18n/servidor";
import { FUSO_PADRAO } from "@/i18n/idiomas";
import { pdfDoMaterial } from "@/server/arquivos/pdf-material";
import type { Acesso } from "./acesso";
import { anexarArquivo } from "./anexos";
import { consultarCnpj, type DadosDoCnpj } from "./consultas-publicas";
import { obterEmpresa } from "./empresas";
import { pode } from "./permissoes/verificador";

/**
 * "Consultar sócios na Receita" na empresa: consulta a base pública pelo CNPJ e, para quem pode
 * editar a empresa, guarda o resultado como anexo (PDF "Consulta à Receita"), para ficar registrado
 * o que a Receita informava naquele dia. A mesma consulta no mesmo dia, com os mesmos dados, não
 * gera um segundo anexo (o arquivo sai idêntico e o anexo repetido é recusado).
 */
export type ConsultaDeSocios = {
  dados: DadosDoCnpj | null;
  /** guardado: novo anexo; repetido: igual a um já guardado; nao: sem permissão ou falhou. */
  anexo: "guardado" | "repetido" | "nao";
};

const diaDeHoje = () => new Intl.DateTimeFormat("en-CA", { timeZone: FUSO_PADRAO }).format(new Date()); // AAAA-MM-DD

export async function pdfDaConsultaDaReceita(
  dados: DadosDoCnpj,
  cnpj: string,
  dia: string,
): Promise<Uint8Array> {
  const t = await tradutor();
  const c = (k: string, p?: Record<string, string | number>) => t(`cadastros.comprovanteReceita.${k}`, p);
  const [a, m, d] = dia.split("-");
  const e = dados.endereco;
  const endereco = [
    [e.logradouro, dados.numero].filter(Boolean).join(", "),
    e.complemento,
    e.bairro,
    [e.cidade, e.uf].filter(Boolean).join(" - "),
    e.cep,
  ]
    .filter(Boolean)
    .join(" · ");
  const socios = dados.socios.length
    ? dados.socios
        .map((s) =>
          [s.nome, s.qualificacao, s.tipo === "pj" ? c("empresaSocia") : s.documentoParcial]
            .filter(Boolean)
            .join(" · "),
        )
        .join("\n")
    : c("semSocios");
  return pdfDoMaterial({
    material: c("titulo"),
    codinome: dados.razaoSocial || formatarCnpj(cnpj),
    subtitulo: c("subtitulo", { cnpj: formatarCnpj(cnpj), data: `${d}/${m}/${a}` }),
    secoes: [
      {
        titulo: c("dadosCadastrais"),
        texto: [
          dados.nomeFantasia && c("nomeFantasia", { valor: dados.nomeFantasia }),
          dados.cnae && c("cnae", { valor: dados.cnae }),
          dados.telefone && c("telefone", { valor: dados.telefone }),
          dados.email && c("email", { valor: dados.email }),
        ]
          .filter(Boolean)
          .join("\n"),
      },
      { titulo: c("endereco"), texto: endereco },
      { titulo: c("socios"), texto: socios },
      {
        titulo: c("fonte"),
        texto: dados.sociosAtualizadosEm
          ? c("fonteComBase", { data: dados.sociosAtualizadosEm.split("-").reverse().join("/") })
          : c("fonteSemBase"),
      },
    ],
    cor: "",
    rodape: c("rodape", { data: `${d}/${m}/${a}` }),
    // Data fixa do dia: a mesma consulta no mesmo dia gera o mesmo arquivo.
    data: new Date(`${dia}T12:00:00Z`),
  });
}

export async function consultarSociosEGuardar(
  acesso: Acesso | null,
  empresaId: string,
): Promise<ConsultaDeSocios> {
  const empresa = await obterEmpresa(acesso, empresaId);
  if (!empresa?.cnpj) return { dados: null, anexo: "nao" };
  const dados = await consultarCnpj(acesso, empresa.cnpj);
  if (!dados || !(await pode(acesso, "empresas", "editar"))) return { dados, anexo: "nao" };
  const dia = diaDeHoje();
  const conteudo = await pdfDaConsultaDaReceita(dados, empresa.cnpj, dia);
  const r = await anexarArquivo(
    acesso,
    { tipo: "empresa", id: empresa.id },
    { categoria: "consulta-receita", nome: `Consulta Receita ${empresa.cnpj} ${dia}.pdf`, conteudo },
  );
  if ("erro" in r) return { dados, anexo: r.erro === "cadastros.anexos.erros.repetido" ? "repetido" : "nao" };
  return { dados, anexo: "guardado" };
}
