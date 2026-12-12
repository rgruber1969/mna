import { describe, expect, it } from "vitest";
import { categoriaDaIdentidade, digitoMrz, lerFormulario, lerIdentidade } from "./leitor-de-identidade";

/** Leitura local de documento de identidade: textos fictícios simulando o OCR. */

const preencher = (t: string) => t.padEnd(44, "<");
const MRZ_1 = preencher("P<BRATESTE<<MARIA<CLARA");
const MRZ_2 = preencher("FZ123456<1BRA8003155F3501014");

describe("passaporte e visto (MRZ)", () => {
  it("dígito verificador pelos pesos 7-3-1", () => {
    expect(digitoMrz("FZ123456<")).toBe(1);
    expect(digitoMrz("800315")).toBe(5);
  });

  it("lê nome, número, nacionalidade e nascimento", () => {
    const i = lerIdentidade(`REPUBLICA FEDERATIVA DO BRASIL\nPASSAPORTE\n${MRZ_1}\n${MRZ_2}`);
    expect(i).toMatchObject({
      tipo: "passaporte",
      nome: "Maria Clara Teste",
      numero: "FZ123456",
      pais: "BRA",
      nacionalidade: "BRA",
      dataNascimento: "1980-03-15",
    });
    expect(categoriaDaIdentidade(i!)).toBe("outro");
  });

  it("ignora os espaços que o OCR põe no meio da MRZ", () => {
    const comEspacos = (l: string) => l.replace(/(.{5})/g, "$1 ");
    const i = lerIdentidade(`${comEspacos(MRZ_1)}\n${comEspacos(MRZ_2)}`);
    expect(i).toMatchObject({ numero: "FZ123456", nome: "Maria Clara Teste", dataNascimento: "1980-03-15" });
  });

  it("dígito verificador errado: sem número (o resto continua)", () => {
    const errada = MRZ_2.replace("FZ123456<1", "FZ123456<7");
    const i = lerIdentidade(`${MRZ_1}\n${errada}`);
    expect(i).toMatchObject({ tipo: "passaporte", numero: "", nome: "Maria Clara Teste" });
  });

  it("nascimento com letra no lugar de número: corrigido pelo dígito verificador (S → 8, O → 0)", () => {
    // OCR de foto: "800315" saiu "SOO315"; "S" pode ser 5 ou 8, e só 8 confere com o dígito 5.
    const l2 = preencher("FZ123456<1BRASOO3155F3501014");
    const i = lerIdentidade(`${preencher("P<BRATESTE<<MARIA<CLARA<<<<<KC<")}\n${l2}`);
    expect(i).toMatchObject({ numero: "FZ123456", dataNascimento: "1980-03-15", nome: "Maria Clara Teste" });
  });

  it("visto e século do nascimento (AA maior que o ano atual → 19AA; menor → 20AA)", () => {
    const l2 = preencher(`X98765432${digitoMrz("X98765432")}USA050210${digitoMrz("050210")}M`);
    const i = lerIdentidade(`${preencher("V<USAEXEMPLO<<JOHN")}\n${l2}`);
    expect(i).toMatchObject({
      tipo: "visto",
      numero: "X98765432",
      pais: "USA",
      nacionalidade: "USA",
      dataNascimento: "2005-02-10",
      nome: "John Exemplo",
    });
  });
});

describe("RG", () => {
  const RG = [
    "REPÚBLICA FEDERATIVA DO BRASIL",
    "ESTADO DO RIO",
    "DE JANEIRO",
    "SECRETARIA DE SEGURANÇA PÚBLICA",
    "CARTEIRA  DE IDENTIDADE",
    "VÁLIDA EM TODO O TERRITÓRIO NACIONAL",
    "REGISTRO GERAL 12. 345.678-X   DATA DE EXPEDIÇÃO 01/02/2010",
    "NOME",
    "JOANA  DA SILVA",
    "FICTÍCIA",
    "FILIAÇÃO",
    "JOSÉ DA SILVA",
    "NATURALIDADE NITERÓI-RJ DATA DE NASCIMENTO",
    "15/03/1980",
  ].join("\n");

  it("lê número, nome em duas linhas, nascimento, UF e órgão; ignora a filiação", () => {
    const i = lerIdentidade(RG);
    expect(i).toEqual({
      tipo: "rg",
      nome: "Joana da Silva Fictícia",
      numero: "12.345.678-X",
      dataNascimento: "1980-03-15",
      orgao: "SSP",
      uf: "RJ",
      pais: "",
      nacionalidade: "",
      cpf: null,
    });
    expect(categoriaDaIdentidade(i!)).toBe("rg");
  });

  it("DETRAN como órgão; Mato Grosso do Sul não vira Mato Grosso; RG com CPF", () => {
    const i = lerIdentidade(
      "ESTADO DE MATO GROSSO DO SUL\nDETRAN\nCARTEIRA DE IDENTIDADE\nREGISTRO GERAL 1234567\nNOME CARLOS EXEMPLO\nCPF 529.982.247-25",
    );
    expect(i).toMatchObject({
      numero: "1234567",
      orgao: "DETRAN",
      uf: "MS",
      nome: "Carlos Exemplo",
      cpf: "52998224725",
    });
  });

  it("texto que não é documento de identidade → null", () => {
    expect(lerIdentidade("CONTRATO SOCIAL DA EMPRESA EXEMPLO LTDA")).toBeNull();
  });

  it("foto com sobras do OCR nas pontas das linhas, número com espaço e data com dois-pontos", () => {
    const i = lerIdentidade(
      [
        "ESTADO DO RIO DE JANEIRO o",
        "CARTEIRA DE IDENTIDADE 2",
        "REGISTRO GERAL 12.345 678.9 o",
        "NOME ro",
        "MARIA EXEMPLO DA SILVA TESTE |",
        "FILIAÇÃO JOSE EXEMPLO á",
        "DATA DE NASCIMENTO 15:03/1980",
      ].join("\n"),
    );
    expect(i).toMatchObject({
      nome: "Maria Exemplo da Silva Teste",
      numero: "12.345.678-9",
      dataNascimento: "1980-03-15",
      uf: "RJ",
    });
  });
});

describe("CNH", () => {
  it("lê nome, registro, nascimento, CPF, DETRAN e UF", () => {
    const i = lerIdentidade(
      [
        "REPÚBLICA FEDERATIVA DO BRASIL",
        "CARTEIRA NACIONAL DE HABILITAÇÃO",
        "NOME",
        "PEDRO TESTE EXEMPLO",
        "DOC. IDENTIDADE / ÓRG. EMISSOR / UF",
        "7654321 SSP RJ",
        "CPF DATA NASCIMENTO",
        "529.982.247-25 20/07/1975",
        "FILIAÇÃO",
        "ANA TESTE",
        "Nº REGISTRO VALIDADE 1ª HABILITAÇÃO",
        "012 3456 7890 10/10/2030 01/01/2000",
        "DETRAN - RJ",
      ].join("\n"),
    );
    expect(i).toEqual({
      tipo: "cnh",
      nome: "Pedro Teste Exemplo",
      numero: "01234567890",
      dataNascimento: "1975-07-20",
      orgao: "DETRAN",
      uf: "RJ",
      pais: "",
      nacionalidade: "",
      cpf: "52998224725",
    });
    expect(categoriaDaIdentidade(i!)).toBe("cnh");
  });
});

describe("formulário com rótulo NOME (sem depender de CPF)", () => {
  it("lê nome, nascimento, e-mail e telefone pelos rótulos", () => {
    expect(
      lerFormulario(
        [
          "FICHA CADASTRAL",
          "Nome completo: Rosa  Exemplo Teste   CPF:",
          "Endereço: Rua Fictícia, 10",
          "Data de nascimento: 02/04/1990",
          "E-mail: Rosa@Exemplo.test",
          "Telefone: (21) 3333-4444",
        ].join("\n"),
      ),
    ).toEqual({
      nome: "Rosa Exemplo Teste",
      dataNascimento: "1990-04-02",
      email: "rosa@exemplo.test",
      telefone: "(21) 3333-4444",
      cpf: null,
    });
  });

  it("rótulo sozinho: nome na linha seguinte, sem juntar a linha depois dela", () => {
    expect(lerFormulario("NOME\nANTONIO FICTICIO\nRUA DAS FLORES")?.nome).toBe("Antonio Ficticio");
  });

  it("CPF de outra pessoa no texto não é ligado; o CPF logo depois do nome é", () => {
    expect(lerFormulario(`BELTRANO SOUZA, CPF 111.444.777-35\n\nNome: Rosa Exemplo Teste`)?.cpf).toBeNull();
    expect(lerFormulario("NOME ROSA EXEMPLO TESTE\nCPF 529.982.247-25")?.cpf).toBe("52998224725");
  });

  it("sem rótulo, nome de empresa ou nome de uma palavra: nada", () => {
    expect(lerFormulario("FULANA DE TAL, brasileira, casada")).toBeNull();
    expect(lerFormulario("NOME EMPRESARIAL\nEMPRESA EXEMPLO LTDA")).toBeNull();
    expect(lerFormulario("Nome: EMPRESA EXEMPLO LTDA")).toBeNull();
    expect(lerFormulario("Nome: Rosa")).toBeNull();
  });
});
