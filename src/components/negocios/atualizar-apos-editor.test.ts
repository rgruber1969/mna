// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  INTERVALO_APOS_EDITOR_MS,
  JANELA_APOS_EDITOR_MS,
  marcarEdicaoNoEditor,
  useAtualizarAposEditor,
} from "./atualizar-apos-editor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Tela({ atualizar }: { atualizar: () => void }) {
  useAtualizarAposEditor(atualizar);
  return null;
}

function montar(atualizar: () => void) {
  const raiz = createRoot(document.createElement("div"));
  act(() => raiz.render(createElement(Tela, { atualizar })));
  return raiz;
}

const voltar = () => act(() => void window.dispatchEvent(new Event("focus")));

describe("atualização dos documentos depois do editor", () => {
  afterEach(() => vi.useRealTimers());

  it("sem editor aberto, voltar para a aba não consulta nada", () => {
    vi.useFakeTimers();
    const atualizar = vi.fn();
    const raiz = montar(atualizar);
    voltar();
    vi.advanceTimersByTime(JANELA_APOS_EDITOR_MS);
    expect(atualizar).not.toHaveBeenCalled();
    act(() => raiz.unmount());
  });

  it("depois do editor, atualiza na volta e a cada 5 s por até 1 minuto", () => {
    vi.useFakeTimers();
    const atualizar = vi.fn();
    const raiz = montar(atualizar);
    marcarEdicaoNoEditor();
    voltar();
    expect(atualizar).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(INTERVALO_APOS_EDITOR_MS * 2);
    expect(atualizar).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(JANELA_APOS_EDITOR_MS * 2);
    const total = atualizar.mock.calls.length;
    expect(total).toBeLessThanOrEqual(1 + JANELA_APOS_EDITOR_MS / INTERVALO_APOS_EDITOR_MS);
    vi.advanceTimersByTime(JANELA_APOS_EDITOR_MS);
    expect(atualizar).toHaveBeenCalledTimes(total);
    // Voltar de novo sem nova edição não recomeça.
    voltar();
    expect(atualizar).toHaveBeenCalledTimes(total);
    act(() => raiz.unmount());
  });
});
