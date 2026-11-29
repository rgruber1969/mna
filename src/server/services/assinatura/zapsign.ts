/**
 * Implementação ZapSign do módulo de assinatura eletrônica (ADR-0024).
 * Só este arquivo conhece a API da plataforma (docs.zapsign.com.br).
 * O `buscar` pode ser trocado nos testes (sem rede).
 */

export type Ambiente = "teste" | "producao";
export type SituacaoDaAssinatura = "pendente" | "assinado" | "recusado" | "cancelado" | "expirado";
export type Signatario = { nome: string; email: string };
export type SignatarioNaPlataforma = Signatario & {
  situacao: string;
  assinadoEm: string | null;
  link: string | null;
};
export type DocumentoNaPlataforma = {
  externoId: string;
  situacao: SituacaoDaAssinatura;
  signatarios: SignatarioNaPlataforma[];
  /** Link temporário (minutos) do PDF assinado, quando houver. */
  arquivoAssinado: string | null;
};
export type Buscar = typeof fetch;

const BASES: Record<Ambiente, string> = {
  teste: "https://sandbox.api.zapsign.com.br/api/v1",
  producao: "https://api.zapsign.com.br/api/v1",
};

export class ErroDaPlataforma extends Error {
  constructor(public status: number) {
    super(`ZapSign respondeu ${status}`);
  }
}

async function chamar(
  ambiente: Ambiente,
  token: string,
  caminho: string,
  init: RequestInit = {},
  buscar: Buscar = fetch,
): Promise<unknown> {
  const r = await buscar(`${BASES[ambiente]}${caminho}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "plataforma-mna/1.0",
      ...init.headers,
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new ErroDaPlataforma(r.status);
  const texto = await r.text();
  return texto ? JSON.parse(texto) : null;
}

/** Situação do documento (a plataforma usa valores em inglês e em português). */
export function situacaoDoDocumento(s: unknown): SituacaoDaAssinatura {
  const v = String(s ?? "").toLowerCase();
  if (v === "signed" || v === "assinado") return "assinado";
  if (v === "refused" || v === "recusado") return "recusado";
  if (v === "rejected" || v === "cancelado" || v === "canceled") return "cancelado";
  if (v === "expired" || v === "expirado") return "expirado";
  return "pendente";
}

type Bruto = {
  token?: string;
  status?: string;
  signed_file?: string | null;
  signers?: {
    name?: string;
    email?: string;
    status?: string;
    signed_at?: string | null;
    sign_url?: string | null;
  }[];
};

function converter(b: Bruto): DocumentoNaPlataforma {
  return {
    externoId: String(b.token ?? ""),
    situacao: situacaoDoDocumento(b.status),
    arquivoAssinado: b.signed_file ?? null,
    signatarios: (b.signers ?? []).map((s) => ({
      nome: s.name ?? "",
      email: s.email ?? "",
      situacao: s.status ?? "",
      assinadoEm: s.signed_at ?? null,
      link: s.sign_url ?? null,
    })),
  };
}

export const zapsign = {
  /** Testa o token (informações do plano; 404 = conta sem plano, mas token válido). */
  async testar(ambiente: Ambiente, token: string, buscar?: Buscar): Promise<boolean> {
    try {
      await chamar(ambiente, token, "/docs/?page=1", {}, buscar);
      return true;
    } catch (e) {
      if (e instanceof ErroDaPlataforma && (e.status === 401 || e.status === 403)) return false;
      throw e;
    }
  },

  async criar(
    ambiente: Ambiente,
    token: string,
    d: { nome: string; pdf: Uint8Array; signatarios: Signatario[]; idInterno: string },
    buscar?: Buscar,
  ): Promise<DocumentoNaPlataforma> {
    const b = (await chamar(
      ambiente,
      token,
      "/docs/",
      {
        method: "POST",
        body: JSON.stringify({
          name: d.nome.slice(0, 255),
          base64_pdf: Buffer.from(d.pdf).toString("base64"),
          lang: "pt-br",
          external_id: d.idInterno,
          signers: d.signatarios.map((s) => ({
            name: s.nome,
            email: s.email,
            auth_mode: "assinaturaTela",
            send_automatic_email: true,
          })),
        }),
      },
      buscar,
    )) as Bruto;
    return converter(b);
  },

  async detalhar(
    ambiente: Ambiente,
    token: string,
    externoId: string,
    buscar?: Buscar,
  ): Promise<DocumentoNaPlataforma> {
    return converter(
      (await chamar(ambiente, token, `/docs/${encodeURIComponent(externoId)}/`, {}, buscar)) as Bruto,
    );
  },

  async cancelar(ambiente: Ambiente, token: string, externoId: string, motivo: string, buscar?: Buscar) {
    await chamar(
      ambiente,
      token,
      "/refuse/",
      { method: "POST", body: JSON.stringify({ doc_token: externoId, rejected_reason: motivo }) },
      buscar,
    );
  },
};
