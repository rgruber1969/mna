import { createServer, type Server } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conferirAntivirus, verificarArquivo } from "./antivirus";

/** clamd de mentira: recebe o INSTREAM e responde FOUND se o arquivo tiver EICAR. */
let servidor: Server;
let porta = 0;
let recebidos: number[] = [];

beforeAll(async () => {
  servidor = createServer((s) => {
    let buf = Buffer.alloc(0);
    s.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      const cab = "zINSTREAM\0";
      if (buf.length < cab.length) return;
      expect(buf.subarray(0, cab.length).toString()).toBe(cab);
      let i = cab.length;
      const corpo: Buffer[] = [];
      while (i + 4 <= buf.length) {
        const n = buf.readUInt32BE(i);
        if (n === 0) {
          const arquivo = Buffer.concat(corpo);
          recebidos.push(arquivo.length);
          s.end(arquivo.includes("EICAR-STANDARD") ? "stream: Eicar-Test-Signature FOUND\0" : "stream: OK\0");
          return;
        }
        if (i + 4 + n > buf.length) return;
        corpo.push(buf.subarray(i + 4, i + 4 + n));
        i += 4 + n;
      }
    });
  });
  await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", () => r()));
  porta = (servidor.address() as { port: number }).port;
});

afterAll(() => servidor.close());

const clamav = () => ({ ANTIVIRUS: "clamav", CLAMAV_HOST: "127.0.0.1", CLAMAV_PORTA: String(porta) });

describe("antivírus ClamAV", () => {
  it("arquivo limpo fica disponível; arquivo grande vai em pedaços inteiro", async () => {
    recebidos = [];
    expect(await verificarArquivo(new Uint8Array(300_000).fill(65), clamav())).toBe("disponivel");
    expect(recebidos).toEqual([300_000]);
  });

  it("vírus encontrado bloqueia", async () => {
    const eicar = Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*");
    expect(await verificarArquivo(eicar, clamav())).toBe("bloqueado");
  });

  it("ClamAV fora do ar: o envio falha, nunca libera sem verificar", async () => {
    await expect(
      verificarArquivo(new Uint8Array([1, 2, 3]), {
        ANTIVIRUS: "clamav",
        CLAMAV_HOST: "127.0.0.1",
        CLAMAV_PORTA: "1",
      }),
    ).rejects.toThrow(/Antivírus indisponível/);
  });

  it("simulado continua bloqueando só o EICAR", async () => {
    expect(await verificarArquivo(Buffer.from("EICAR-STANDARD-ANTIVIRUS-TEST-FILE"), {})).toBe("bloqueado");
    expect(await verificarArquivo(Buffer.from("ok"), {})).toBe("disponivel");
  });

  it("produção real recusa iniciar com o antivírus simulado", () => {
    expect(() => conferirAntivirus({ AMBIENTE: "producao" })).toThrow(/ANTIVIRUS=clamav/);
    expect(() => conferirAntivirus({ AMBIENTE: "producao", ANTIVIRUS: "clamav" })).not.toThrow();
    expect(() => conferirAntivirus({ ANTIVIRUS: "norton" })).toThrow(/inválido/);
    expect(() => conferirAntivirus({ AMBIENTE: "demonstracao" })).not.toThrow();
  });
});
