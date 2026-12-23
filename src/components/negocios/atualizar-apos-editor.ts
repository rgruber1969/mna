"use client";

import { useEffect, useRef } from "react";

/** Intervalo entre as atualizações depois que a pessoa volta do editor. */
export const INTERVALO_APOS_EDITOR_MS = 5_000;
/** Por quanto tempo continua atualizando: o editor só avisa o sistema alguns segundos depois de fechado, e a versão nova ainda passa pelo antivírus. */
export const JANELA_APOS_EDITOR_MS = 60_000;

let editorAbertoEm: number | null = null;

/** Chamado ao abrir o editor de Word numa aba nova ("Editar no navegador"). */
export function marcarEdicaoNoEditor() {
  editorAbertoEm = Date.now();
}

/**
 * Depois de "Editar no navegador", quando a pessoa volta para esta aba, a
 * lista de documentos se atualiza na hora e depois a cada 5 segundos, por
 * até 1 minuto, para a versão nova aparecer sem recarregar a página. Sem
 * edição aberta, não consulta nada.
 */
export function useAtualizarAposEditor(atualizar: () => void) {
  const atualizarRef = useRef(atualizar);
  useEffect(() => {
    atualizarRef.current = atualizar;
  }, [atualizar]);
  useEffect(() => {
    let relogio: ReturnType<typeof setInterval> | null = null;
    const parar = () => {
      if (relogio) clearInterval(relogio);
      relogio = null;
    };
    const voltou = () => {
      if (document.visibilityState !== "visible" || editorAbertoEm === null) return;
      editorAbertoEm = null;
      parar();
      const inicio = Date.now();
      atualizarRef.current();
      relogio = setInterval(() => {
        if (Date.now() - inicio >= JANELA_APOS_EDITOR_MS) return parar();
        if (document.visibilityState === "visible") atualizarRef.current();
      }, INTERVALO_APOS_EDITOR_MS);
    };
    document.addEventListener("visibilitychange", voltou);
    window.addEventListener("focus", voltou);
    return () => {
      document.removeEventListener("visibilitychange", voltou);
      window.removeEventListener("focus", voltou);
      parar();
    };
  }, []);
}
