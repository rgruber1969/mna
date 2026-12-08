import { connect } from "node:net";

/**
 * Conversa com o ClamAV (serviço clamd) pela rede, no protocolo INSTREAM
 * (ADR-0016, adendo de 2026-12-08; ADR-0034, regra 5): o arquivo vai em
 * pedaços para o clamd, que responde "OK" ou o nome do vírus encontrado.
 * Sem dependência externa: só node:net. O clamd roda em contêiner próprio,
 * na mesma máquina, sem porta aberta para fora.
 */

const PEDACO = 64 * 1024;

export type RespostaDoClamav = { limpo: true } | { limpo: false; assinatura: string };

export class AntivirusIndisponivel extends Error {
  constructor(motivo: string) {
    // Só o motivo técnico; nunca o nome nem o conteúdo do arquivo.
    super(`Antivírus indisponível: ${motivo}`);
  }
}

export function verificarNoClamav(
  conteudo: Uint8Array,
  opcoes: { host: string; porta: number; limiteMs?: number },
): Promise<RespostaDoClamav> {
  return new Promise((resolver, rejeitar) => {
    const socket = connect({ host: opcoes.host, port: opcoes.porta });
    const partes: Buffer[] = [];
    let terminou = false;
    const fim = (erro: Error | null, r?: RespostaDoClamav) => {
      if (terminou) return;
      terminou = true;
      socket.destroy();
      if (erro) rejeitar(erro);
      else resolver(r!);
    };
    socket.setTimeout(opcoes.limiteMs ?? 60_000, () => fim(new AntivirusIndisponivel("tempo esgotado")));
    socket.on("error", (e: NodeJS.ErrnoException) =>
      fim(new AntivirusIndisponivel(e.code ?? "falha de rede")),
    );
    socket.on("data", (d) => partes.push(d));
    socket.on("end", () => {
      const texto = Buffer.concat(partes).toString("utf8").replace(/\0/g, "").trim();
      // Respostas: "stream: OK", "stream: <Assinatura> FOUND" ou "... ERROR".
      if (/:\s*OK$/.test(texto)) return fim(null, { limpo: true });
      const achado = /:\s*(.+)\s+FOUND$/.exec(texto);
      if (achado) return fim(null, { limpo: false, assinatura: achado[1] });
      fim(
        new AntivirusIndisponivel(
          /size limit/i.test(texto) ? "arquivo acima do limite do clamd" : "resposta inesperada",
        ),
      );
    });
    socket.on("connect", () => {
      socket.write("zINSTREAM\0");
      for (let i = 0; i < conteudo.length; i += PEDACO) {
        const pedaco = conteudo.subarray(i, i + PEDACO);
        const tamanho = Buffer.alloc(4);
        tamanho.writeUInt32BE(pedaco.length);
        socket.write(tamanho);
        socket.write(pedaco);
      }
      socket.write(Buffer.alloc(4)); // tamanho zero: fim do arquivo
    });
  });
}

/**
 * Versão do ClamAV e data das assinaturas (comando VERSION do clamd), para a
 * situação das rotinas no console. Resposta: "ClamAV 1.4.1/27480/Mon Dec  8 08:24:01 2026".
 */
export function versaoDoClamav(opcoes: {
  host: string;
  porta: number;
  limiteMs?: number;
}): Promise<{ versao: string; assinaturas: string | null }> {
  return new Promise((resolver, rejeitar) => {
    const socket = connect({ host: opcoes.host, port: opcoes.porta });
    const partes: Buffer[] = [];
    socket.setTimeout(opcoes.limiteMs ?? 3_000, () => {
      socket.destroy();
      rejeitar(new AntivirusIndisponivel("tempo esgotado"));
    });
    socket.on("error", (e: NodeJS.ErrnoException) =>
      rejeitar(new AntivirusIndisponivel(e.code ?? "falha de rede")),
    );
    socket.on("data", (d) => partes.push(d));
    socket.on("end", () => {
      const [versao, , data] = Buffer.concat(partes).toString("utf8").replace(/\0/g, "").trim().split("/");
      if (!versao?.startsWith("ClamAV")) return rejeitar(new AntivirusIndisponivel("resposta inesperada"));
      resolver({ versao, assinaturas: data?.trim() || null });
    });
    socket.on("connect", () => socket.write("zVERSION\0"));
  });
}
