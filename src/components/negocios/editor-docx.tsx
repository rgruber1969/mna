"use client";

import { useEffect, useRef, useState } from "react";

type DocsApi = {
  DocEditor: new (id: string, config: Record<string, unknown>) => { destroyEditor: () => void };
};

/**
 * Editor OnlyOffice na página (ADR-0026). O script vem do servidor de edição
 * configurado; a configuração já chega assinada pelo servidor da aplicação.
 */
export function EditorDocx({
  servidor,
  config,
  textos,
}: {
  servidor: string;
  config: Record<string, unknown>;
  textos: { carregando: string; explica: string; foraDoAr: string };
}) {
  const [situacao, setSituacao] = useState<"carregando" | "pronto" | "falhou">("carregando");
  const editor = useRef<{ destroyEditor: () => void } | null>(null);
  useEffect(() => {
    const script = document.createElement("script");
    script.src = `${servidor}/web-apps/apps/api/documents/api.js`;
    script.async = true;
    script.onload = () => {
      const api = (window as unknown as { DocsAPI?: DocsApi }).DocsAPI;
      if (!api) return setSituacao("falhou");
      editor.current = new api.DocEditor("editor-docx", {
        ...config,
        width: "100%",
        height: "100%",
        events: { onAppReady: () => setSituacao("pronto") },
      });
    };
    script.onerror = () => setSituacao("falhou");
    document.body.appendChild(script);
    return () => {
      editor.current?.destroyEditor();
      script.remove();
    };
  }, [servidor, config]);
  return (
    <main className="bg-background flex h-screen flex-col">
      <p className="text-muted border-border border-b px-4 py-1.5 text-xs">{textos.explica}</p>
      {situacao === "carregando" && <p className="text-muted px-4 py-2 text-sm">{textos.carregando}</p>}
      {situacao === "falhou" && <p className="text-danger px-4 py-2 text-sm">{textos.foraDoAr}</p>}
      <div className="min-h-0 flex-1">
        <div id="editor-docx" />
      </div>
    </main>
  );
}
