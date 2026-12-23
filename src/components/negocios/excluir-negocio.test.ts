import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/acoes/negocios", () => ({ excluirNegocioAcao: vi.fn() }));
vi.mock("@/components/usuarios/formularios", () => ({ useAcaoComAtualizacao: vi.fn() }));

const { codinomeConfere } = await import("./excluir-negocio");

describe("confirmação da exclusão do negócio", () => {
  it("libera só com o codinome, sem diferença de maiúsculas nem espaços nas pontas", () => {
    expect(codinomeConfere("Projeto Jatobá", "Projeto Jatobá")).toBe(true);
    expect(codinomeConfere("  projeto jatobá ", "Projeto Jatobá")).toBe(true);
    expect(codinomeConfere("Projeto", "Projeto Jatobá")).toBe(false);
    expect(codinomeConfere("", "Projeto Jatobá")).toBe(false);
    expect(codinomeConfere("Projeto Jatoba", "Projeto Jatobá")).toBe(false);
  });
});
