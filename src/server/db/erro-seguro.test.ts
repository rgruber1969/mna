import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { banco } from "./cliente";
import { ErroDeBanco } from "./erro-seguro";
import { resumoDoErro } from "@/server/log-seguro";

describe("erro de banco sem dados pessoais (M3)", () => {
  it("consulta que falha não carrega parâmetros, consulta nem detalhe", async () => {
    const segredo = "fulano.segredo@exemplo.test";
    const erro = await banco()
      .execute(sql`select ${segredo}::int`)
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(erro).toBeInstanceOf(ErroDeBanco);
    expect((erro as ErroDeBanco).code).toBe("22P02");
    const tudo =
      JSON.stringify(erro) + String(erro) + (erro as Error).stack + JSON.stringify((erro as Error).cause);
    expect(tudo).not.toContain("segredo");
    expect(tudo).not.toContain("select");
    expect(resumoDoErro(erro)).toEqual({ tipo: "ErroDeBanco", codigo: "22P02" });
  });

  it("resumo de erro comum leva só o tipo", () => {
    expect(resumoDoErro(new TypeError("dado pessoal aqui"))).toEqual({ tipo: "TypeError" });
  });
});
