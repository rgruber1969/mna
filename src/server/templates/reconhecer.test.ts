import { describe, expect, it } from "vitest";
import { docxDeParagrafos } from "@/server/arquivos/docx-simples";
import { valoresLivres } from "@/server/services/templates-dados";
import { LOI_DE_TESTE } from "@/testes/loi-de-teste";
import {
  aplicarTrocas,
  paragrafosDoModelo,
  preencherModelo,
  tagsDoModelo,
  tagsForaDoCatalogo,
} from "./motor";
import { APAGAR_TRECHO } from "@/config/templates";
import { acharSensiveis, reconhecer, reconhecerComRegistro, type Achado } from "./reconhecer";

const docx = docxDeParagrafos(LOI_DE_TESTE.map((texto) => ({ texto })));
const paragrafos = paragrafosDoModelo(docx);
const achados = reconhecer(paragrafos, "negocio");
/** Sugestão do achado com este valor no parágrafo (n-ésima ocorrência). */
const sugestao = (p: number, valor: string, n = 0) =>
  achados.filter((a) => a.paragrafo === p && a.valor === valor)[n]?.sugestao;

describe("análise do modelo (LOI fictícia)", () => {
  it("lê os parágrafos do DOCX na mesma ordem", () => {
    expect(paragrafos).toEqual(LOI_DE_TESTE);
  });

  it("1–3. local e data, destinatários com e-mail e 'Prezada'", () => {
    expect(sugestao(0, "Cidade Alfa, 08 de dezembro de 2025")).toBe("{{data.localEData}}");
    expect(sugestao(1, LOI_DE_TESTE[1].slice(5))).toBe("{{negocio.destinatarios}}");
    expect(sugestao(2, "Maria Teste Silva")).toBe("{{socios.0.nome}}");
  });

  it("4. compradora: razão social, cidade, estado, endereço, CEP e apelido", () => {
    expect(sugestao(3, "ALFA SOFT TECNOLOGIA SA")).toBe("{{compradora.razaoSocial}}");
    expect(sugestao(3, "Cidade Beta")).toBe("{{compradora.cidade}}");
    expect(sugestao(3, "Santa Catarina")).toBe("{{compradora.estado}}");
    expect(sugestao(3, "Rua das Acácias")).toBe("{{compradora.logradouro}}");
    expect(sugestao(3, "450")).toBe("{{compradora.numero}}");
    expect(sugestao(3, "Jardim Exemplo")).toBe("{{compradora.bairro}}");
    expect(sugestao(3, "89000-123")).toBe("{{compradora.cep}}");
    expect(sugestao(3, "Alfa Soft")).toBe("{{condicoes.apelidoCompradora}}");
  });

  it("5–6. percentual com extenso e vendedoras com CNPJ e apelido coletivo", () => {
    expect(sugestao(3, "100%")).toBe("{{negocio.percentual}}");
    expect(sugestao(3, "cem por cento")).toBe("{{negocio.percentualExtenso}}");
    expect(
      sugestao(
        3,
        "GAMA SERVICOS LTDA de CNPJ 11.222.333/0001-81 e DELTA SISTEMAS LTDA de CNPJ 11.444.777/0001-61",
      ),
    ).toBe("{{negocio.vendedorasComCnpj}}");
    const gd = achados.find((a) => a.valor === "GD");
    // O apelido das vendedoras agora é campo da oferta (termos da carta).
    expect(gd).toMatchObject({ sugestao: "{{condicoes.apelidoVendedoras}}" });
    expect(gd?.livre).toBeUndefined();
  });

  it("7–9. valuation, à vista e parcelado com os extensos e a lista de parcelas", () => {
    expect(sugestao(4, "R$ 8.500.000,00")).toBe("{{condicoes.valuation}}");
    expect(sugestao(4, "oito milhões e quinhentos mil reais")).toBe("{{condicoes.valuationExtenso}}");
    expect(sugestao(5, "58,82%")).toBe("{{condicoes.vistaPercentual}}");
    expect(sugestao(5, "R$ 5.000.000,00")).toBe("{{condicoes.vista}}");
    expect(sugestao(5, "cinco milhões de reais")).toBe("{{condicoes.vistaExtenso}}");
    expect(sugestao(6, "35,30%")).toBe("{{condicoes.parceladoPercentual}}");
    expect(sugestao(6, "R$ 3.000.000,00")).toBe("{{condicoes.parcelado}}");
    expect(sugestao(6, "três milhões de reais")).toBe("{{condicoes.parceladoExtenso}}");
    expect(sugestao(6, "R$ 1.500.000,00")).toBe("{{parcelas.0.valor}}");
    expect(sugestao(6, "um milhão e quinhentos mil reais", 0)).toBe("{{parcelas.0.valorExtenso}}");
    // Sem espaço depois do "R$".
    expect(sugestao(6, "R$1.500.000,00")).toBe("{{parcelas.1.valor}}");
    expect(sugestao(6, "um milhão e quinhentos mil reais", 1)).toBe("{{parcelas.1.valorExtenso}}");
    expect(sugestao(6, "um ano")).toBe("{{livre.prazo_parcela}}");
    expect(sugestao(6, "2 anos")).toBe("{{livre.prazo_parcela_2}}");
  });

  it("10–12. retenção (com espaço não separável), correção e earn-out", () => {
    expect(sugestao(7, "R$ 500.000,00")).toBe("{{condicoes.retencaoValor}}");
    expect(sugestao(7, "quinhentos mil reais")).toBe("{{condicoes.retencaoValorExtenso}}");
    expect(sugestao(7, "5º ano")).toBe("{{condicoes.retencaoPrazo}}");
    expect(sugestao(8, "CDI")).toBe("{{condicoes.correcao}}");
    expect(sugestao(9, "5,88%")).toBe("{{condicoes.earnoutPercentual}}");
    expect(sugestao(9, "R$ 500.000,00")).toBe("{{condicoes.earnoutValor}}");
    expect(sugestao(9, "quinhentos mil reais")).toBe("{{condicoes.earnoutValorExtenso}}");
    expect(sugestao(9, "18 meses")).toBe("{{condicoes.earnoutMesesTexto}}");
    expect(sugestao(9, "condicionado ao atingimento das metas de receita")).toBe("{{condicoes.earnout}}");
  });

  it("13–18. não-concorrência, confidencialidade, prazos, multas, validade e closing viram termos da oferta", () => {
    expect(sugestao(10, "2 anos")).toBe("{{condicoes.naoConcorrenciaPrazo}}");
    expect(sugestao(10, "3 anos")).toBe("{{condicoes.naoConcorrenciaLimite}}");
    expect(sugestao(10, "R$ 1.000.000,00")).toBe("{{condicoes.naoConcorrenciaMulta}}");
    expect(sugestao(10, "50%")).toBe("{{condicoes.naoConcorrenciaMultaPercentual}}");
    expect(sugestao(11, "3 (três) anos")).toBe("{{condicoes.confidencialidadeAnosTexto}}");
    expect(sugestao(12, "90 (noventa) dias")).toBe("{{condicoes.exclusividadeDiasTexto}}");
    expect(sugestao(12, "30 (trinta) dias")).toBe("{{condicoes.renovacaoDiasTexto}}");
    expect(sugestao(12, "31 de março de 2026")).toBe("{{condicoes.dataAlvoExtenso}}");
    expect(sugestao(13, "R$ 500.000,00")).toBe("{{condicoes.exclusividadeMulta}}");
    expect(sugestao(13, "quinhentos mil reais")).toBe("{{condicoes.exclusividadeMultaExtenso}}");
    expect(sugestao(13, "10%")).toBe("{{condicoes.exclusividadeMultaPercentual}}");
    expect(sugestao(14, "2 (dois) dias")).toBe("{{condicoes.validadeDiasTexto}}");
    expect(sugestao(15, "entre 3 e 6 meses")).toBe("{{condicoes.prazoClosing}}");
    // Num contrato não há esses campos: viram campos livres.
    const doContrato = reconhecer(paragrafos, "contrato");
    const multa = doContrato.find((a) => a.paragrafo === 13 && a.tipo === "valor");
    expect(multa).toMatchObject({
      sugestao: "{{livre.multa_exclusividade}}",
      livre: { tipo: "valor", exemplo: "R$ 500.000,00" },
    });
  });

  it("19. assinaturas por lado (nome e cargo) e testemunha", () => {
    expect(sugestao(16, "ALFA SOFT TECNOLOGIA SA")).toBe("{{compradora.razaoSocial}}");
    expect(sugestao(17, "Carlos Exemplo Pereira")).toBe("{{signatariosComprador.0.nome}}");
    expect(sugestao(18, "Diretor Presidente")).toBe("{{signatariosComprador.0.cargo}}");
    expect(sugestao(19, "GAMA SERVICOS LTDA e DELTA SISTEMAS LTDA")).toBe("{{negocio.vendedorasNomes}}");
    expect(sugestao(20, "Maria Teste Silva")).toBe("{{signatariosVendedor.0.nome}}");
    expect(sugestao(21, "João Exemplo Souza")).toBe("{{signatariosVendedor.1.nome}}");
    expect(sugestao(22, "Ana Ficticia Lima")).toBe("{{signatariosVendedor.2.nome}}");
    expect(sugestao(23, "Pedro Ficticio Rocha")).toBe("{{testemunhas.0.nome}}");
  });

  it("20. log da plataforma de assinatura vem ignorado; o CPF dele vem marcado para apagar", () => {
    const cpf = achados.find((a) => a.valor === "123.456.789-09");
    expect(cpf).toMatchObject({ sugestao: APAGAR_TRECHO, sensivel: "cpf", assunto: "sensiveis" });
    expect(cpf?.opcoes).toContain("{{socios.0.cpf}}");
    expect(
      achados.filter((a) => a.paragrafo >= 24 && !a.sensivel).every((a) => a.ignorado && !a.sugestao),
    ).toBe(true);
  });

  it("acha muito mais que a análise antiga (12 valores) e agrupa por assunto", () => {
    const propostos = achados.filter((a) => a.sugestao && !a.sensivel);
    expect(propostos.length).toBeGreaterThanOrEqual(55);
    expect(new Set(propostos.map((a) => a.assunto))).toEqual(
      new Set(["datas", "vendedoras", "compradora", "negocio", "preco", "livres", "partes", "prazos"]),
    );
  });

  it("registro de base vem primeiro e o genérico completa o resto", () => {
    const r = reconhecerComRegistro(paragrafos, "negocio", [
      { valor: "Alfa Soft", tag: "{{compradora.nomeFantasia}}", tipo: "texto" },
      { valor: "R$ 8.500.000,00", tag: "{{negocio.valorEstimado}}", tipo: "valor" },
    ]);
    const de = (v: string): Achado | undefined => r.find((a) => a.valor === v);
    expect(de("R$ 8.500.000,00")).toMatchObject({
      origem: "registro",
      sugestao: "{{negocio.valorEstimado}}",
    });
    expect(de("58,82%")).toMatchObject({ origem: "generico", sugestao: "{{condicoes.vistaPercentual}}" });
  });

  it("aplica as trocas por posição e gera com campos livres (com extenso automático do valor)", () => {
    const escolhidos = achados.filter((a) => a.sugestao && !a.sensivel);
    const livres = [
      ...new Map(escolhidos.filter((a) => a.livre).map((a) => [a.livre!.nome, a.livre!])).values(),
    ];
    const r = aplicarTrocas(
      docx,
      escolhidos.map((a) => ({ ...a, tag: a.sugestao })),
    );
    if ("erro" in r) throw new Error(r.erro);
    expect(r.trocadas).toBe(escolhidos.length);
    const modelo = paragrafosDoModelo(r.conteudo);
    expect(modelo[13]).toBe(
      "10. Exclusividade: em caso de descumprimento, multa de {{condicoes.exclusividadeMulta}} ({{condicoes.exclusividadeMultaExtenso}}), além de multa no valor de {{condicoes.exclusividadeMultaPercentual}} do valuation.",
    );
    expect(modelo[6]).toContain("após {{livre.prazo_parcela}} do Closing");
    expect(modelo[25]).toContain("123.456.789-09");
    const tags = tagsDoModelo(r.conteudo);
    if ("erro" in tags) throw new Error(tags.erro);
    expect(tagsForaDoCatalogo("negocio", tags, livres)).toEqual([]);
    const gerado = preencherModelo(r.conteudo, {
      livre: valoresLivres(livres, { prazo_parcela: "dezoito meses" }),
      condicoes: {
        exclusividadeMulta: "R$ 750.000,00",
        exclusividadeMultaExtenso: "setecentos e cinquenta mil reais",
        exclusividadeMultaPercentual: "12,50%",
      },
    });
    if ("erro" in gerado) throw new Error(gerado.erro);
    const linhas = paragrafosDoModelo(gerado);
    // Parágrafos que ficaram vazios (tags sem dados no teste) somem da lista: procura pelo começo.
    expect(linhas.find((l) => l.startsWith("10. "))).toBe(
      "10. Exclusividade: em caso de descumprimento, multa de R$ 750.000,00 (setecentos e cinquenta mil reais), além de multa no valor de 12,50% do valuation.",
    );
    // Campo livre informado e, sem valor informado, o exemplo achado no modelo.
    expect(linhas.find((l) => l.startsWith("3. "))).toContain("após dezoito meses do Closing");
    expect(linhas.find((l) => l.startsWith("3. "))).toContain("após 2 anos do Closing");
    // Valor livre ganha o extenso automático.
    expect(
      valoresLivres([{ nome: "multa", rotulo: "Multa", exemplo: "R$ 500.000,00", tipo: "valor" }], {
        multa: "750000",
      }),
    ).toEqual({
      multa: "R$ 750.000,00",
      multaExtenso: "setecentos e cinquenta mil reais",
    });
  });
});

describe("CPF e RG na revisão (ADR-0007, adendo de 2026-12-12)", () => {
  const texto = "Sócio: Fulano de Tal, CPF 529.982.247-25, RG nº 12.345.678-9 SSP/SC.";

  it("acha CPF (com pontuação ou 11 dígitos depois de 'CPF') e RG (depois de 'RG' ou 'identidade')", () => {
    expect(acharSensiveis(texto).map((x) => [x.tipo, texto.slice(x.inicio, x.fim)])).toEqual([
      ["cpf", "529.982.247-25"],
      ["rg", "12.345.678-9"],
    ]);
    expect(acharSensiveis("inscrito no CPF sob o nº 52998224725").map((x) => x.tipo)).toEqual(["cpf"]);
    expect(acharSensiveis("portador da carteira de identidade 4.567.890").map((x) => x.tipo)).toEqual(["rg"]);
    expect(acharSensiveis("portador da CNH nº 12345678900").map((x) => x.tipo)).toEqual(["rg"]);
    // Telefone, CNPJ e números soltos não são CPF nem RG.
    expect(acharSensiveis("Telefone 48999998888, CNPJ 11.222.333/0001-81, ORG 123456")).toEqual([]);
  });

  it("negócio, oferta e contrato: CPF vem marcado, sem tag escolhida, com as tags de CPF e 'apagar'", () => {
    for (const alvo of ["negocio", "oferta", "contrato"] as const) {
      const [cpf, rg] = reconhecer([texto], alvo).filter((a) => a.sensivel);
      expect(cpf).toMatchObject({ tipo: "cpf", sugestao: "", sensivel: "cpf", assunto: "sensiveis" });
      expect(cpf.opcoes).toContain(APAGAR_TRECHO);
      expect(cpf.opcoes!.length).toBeGreaterThan(1);
      expect(rg).toMatchObject({ tipo: "rg", sugestao: APAGAR_TRECHO, opcoes: [APAGAR_TRECHO] });
    }
    const contrato = reconhecer([texto], "contrato").find((a) => a.sensivel === "cpf")!;
    expect(contrato.opcoes).toContain("{{representantesContratantes.0.cpf}}");
    expect(contrato.opcoes).toContain("{{#representantesContratadas}}{{cpf}}{{/representantesContratadas}}");
    const negocio = reconhecer([texto], "negocio").find((a) => a.sensivel === "cpf")!;
    expect(negocio.opcoes).toEqual(
      expect.arrayContaining(["{{socios.0.cpf}}", "{{signatariosVendedor.4.cpf}}"]),
    );
  });

  it("materiais para as compradoras: CPF só pode ser apagado", () => {
    for (const alvo of ["ebook_teaser", "onepager_teaser", "ebook_completo", "onepager_completo"] as const) {
      const cpf = reconhecer([texto], alvo).find((a) => a.sensivel === "cpf")!;
      expect(cpf).toMatchObject({ sugestao: APAGAR_TRECHO, opcoes: [APAGAR_TRECHO] });
    }
  });

  it("registro de base: reconhece a pessoa pelo CPF (só dígitos) e propõe a tag dela", () => {
    const conhecidos = new Map([["52998224725", "{{socios.1.cpf}}"]]);
    const [cpf] = reconhecerComRegistro(
      [texto, "Outro: CPF 111.444.777-35."],
      "negocio",
      [],
      conhecidos,
    ).filter((a) => a.sensivel === "cpf");
    expect(cpf).toMatchObject({ sugestao: "{{socios.1.cpf}}", reconhecido: true, origem: "registro" });
    const outro = reconhecerComRegistro(["Outro: CPF 111.444.777-35."], "negocio", [], conhecidos)[0];
    expect(outro).toMatchObject({ sugestao: "", sensivel: "cpf" });
    expect(outro.reconhecido).toBeUndefined();
  });
});

describe("endereço pelo contexto (contrato)", () => {
  const ps = [
    "CONTRATANTE: AGRO TESTE LTDA., pessoa jurídica de direito privado, inscrita no CNPJ sob o nº 11.222.333/0001-81, com sede na Rodovia BR-050, Km 120, Zona Rural, Cidade Alfa/MG, CEP 38001-970, neste ato representada por seu sócio-administrador, residente e domiciliado na Rua das Flores, nº 50, Centro, Cidade Alfa/MG, CEP 38000-100.",
    "CONTRATADA: SOUZA TESTE ADVOGADOS, sociedade de advogados inscrita no CNPJ sob o nº 44.555.666/0001-81, com sede na Avenida Exemplo, nº 1000, 10º andar, Bela Vista, Cidade Beta - SP, CEP 01310-100, neste ato representada por sua sócia.",
  ];
  const a = reconhecer(ps, "contrato");
  const s = (p: number, valor: string) => a.find((x) => x.paragrafo === p && x.valor === valor)?.sugestao;

  it("contratante: razão social, CNPJ e endereço com Km, bairro sem a palavra e Cidade/UF", () => {
    expect(s(0, "AGRO TESTE LTDA")).toBe("{{contratantes.0.nome}}");
    expect(s(0, "11.222.333/0001-81")).toBe("{{contratantes.0.cnpj}}");
    expect(s(0, "Rodovia BR-050")).toBe("{{contratantes.0.logradouro}}");
    expect(s(0, "Km 120")).toBe("{{contratantes.0.numero}}");
    expect(s(0, "Zona Rural")).toBe("{{contratantes.0.bairro}}");
    expect(s(0, "Cidade Alfa")).toBe("{{contratantes.0.cidade}}");
    expect(s(0, "MG")).toBe("{{contratantes.0.uf}}");
    expect(s(0, "38001-970")).toBe("{{contratantes.0.cep}}");
  });

  it("residente e domiciliado: endereço do representante", () => {
    expect(s(0, "Rua das Flores")).toBe("{{representantesContratantes.0.logradouro}}");
    expect(s(0, "50")).toBe("{{representantesContratantes.0.numero}}");
    expect(s(0, "Centro")).toBe("{{representantesContratantes.0.bairro}}");
    expect(s(0, "38000-100")).toBe("{{representantesContratantes.0.cep}}");
  });

  it("contratada sem LTDA pelo rótulo: complemento '10º andar' e 'Cidade - UF' separados", () => {
    expect(s(1, "44.555.666/0001-81")).toBe("{{contratadas.0.cnpj}}");
    expect(s(1, "1000")).toBe("{{contratadas.0.numero}}");
    expect(s(1, "10º andar")).toBe("{{contratadas.0.complemento}}");
    expect(s(1, "Bela Vista")).toBe("{{contratadas.0.bairro}}");
    expect(s(1, "Cidade Beta")).toBe("{{contratadas.0.cidade}}");
    expect(s(1, "SP")).toBe("{{contratadas.0.uf}}");
    expect(s(1, "01310-100")).toBe("{{contratadas.0.cep}}");
  });
});

describe("modelo vindo de PDF (uma linha por parágrafo)", () => {
  const ps = [
    "CONTRATANTE: AGRO TESTE LTDA., pessoa jurídica de direito privado, inscrita no",
    "CNPJ sob o nº 11.222.333/0001-81, com sede na Rodovia BR-050, Km 120, Zona Rural,",
    "Cidade Alfa/MG, CEP 38001-970, neste ato representada por seu sócio-administrador, JOÃO",
    "CONTRATADA: ESCRITÓRIO TESTE SOCIEDADE DE ADVOGADOS, sociedade",
    "de advogados inscrita no CNPJ sob o nº 44.555.666/0001-81, com sede na Avenida",
    "Exemplo, nº 1000, 10º andar, Bela Vista, Cidade Beta/SP, CEP 01310-100, neste ato",
    "Diretor Presidente",
  ];
  const a = reconhecer(ps, "contrato");
  const s = (p: number, valor: string) => a.find((x) => x.paragrafo === p && x.valor === valor)?.sugestao;

  it("lê as linhas da mesma frase juntas e devolve cada achado à sua linha", () => {
    expect(s(1, "Zona Rural")).toBe("{{contratantes.0.bairro}}");
    expect(s(2, "Cidade Alfa")).toBe("{{contratantes.0.cidade}}");
    expect(s(2, "MG")).toBe("{{contratantes.0.uf}}");
    expect(s(2, "38001-970")).toBe("{{contratantes.0.cep}}");
    expect(s(3, "ESCRITÓRIO TESTE SOCIEDADE DE ADVOGADOS")).toBe("{{contratadas.0.nome}}");
    expect(s(4, "44.555.666/0001-81")).toBe("{{contratadas.0.cnpj}}");
    expect(s(5, "Cidade Beta")).toBe("{{contratadas.0.cidade}}");
    expect(s(5, "SP")).toBe("{{contratadas.0.uf}}");
    expect(s(5, "01310-100")).toBe("{{contratadas.0.cep}}");
  });

  it("o que atravessa duas linhas fica de fora (Avenida | Exemplo)", () => {
    expect(a.some((x) => x.valor.includes("Avenida"))).toBe(false);
  });
});
