import type { ComponentProps } from "react";

/**
 * Ícones das ações de linha (listas e tabelas), no lugar do texto: lápis
 * (editar), lixeira (excluir ou remover), seta para baixo (baixar), lupa
 * (visualizar) e seta para cima (nova versão). Sempre com dica
 * (title) e nome acessível (aria-label) iguais ao texto que substituem. Os
 * botões principais dos formulários (Salvar, Criar) continuam com texto.
 */
export type TipoDeAcao =
  | "editar"
  | "excluir"
  | "baixar"
  | "visualizar"
  | "novaVersao"
  | "assinar"
  | "editarDocumento"
  | "original"
  | "conversa"
  | "comentar"
  | "acesso"
  | "converterPdf"
  | "template";

const DESENHOS: Record<TipoDeAcao, string> = {
  editar: "M4 20h4l11-11-4-4L4 16zM13 7l4 4",
  excluir: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  baixar: "M12 4v11M7 10l5 5 5-5M5 20h14",
  visualizar: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  novaVersao: "M12 20V9M7 14l5-5 5 5M5 4h14",
  assinar: "M3 21c3 0 4-3 6-3s2 2 4 2 3-2 4-2M14 4l4 4-8 8H6v-4z",
  editarDocumento: "M14 3H6v18h12V7zM14 3v4h4M9 17l1-3 5-5 2 2-5 5z",
  original: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  conversa: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5",
  comentar: "M4 5h16v11H9l-5 4zM12 8v6M9 11h6",
  acesso: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3 3-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M18 15c2 .5 3 2 3 5",
  converterPdf: "M14 3H6v18h12V7zM14 3v4h4M8 13h2a1.5 1.5 0 0 1 0 3H8v-5M13 16v-5h1.5a2.5 2.5 0 0 1 0 5z",
  template: "M4 4h16v16H4zM4 9h16M9 9v11M12 13h5M12 16h3",
};

export function IconeDeAcao({ tipo }: { tipo: TipoDeAcao }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <path d={DESENHOS[tipo]} />
    </svg>
  );
}

/** Link só com o ícone (mesmo visual do botão), para ações que abrem outra página. */
export function LinkDeIcone({
  tipo,
  rotulo,
  className = "",
  ...props
}: { tipo: TipoDeAcao; rotulo: string } & Omit<ComponentProps<"a">, "children">) {
  return (
    <a
      title={rotulo}
      aria-label={rotulo}
      {...props}
      className={`text-muted hover:bg-primary-soft hover:text-primary inline-grid h-7 w-7 place-items-center rounded-md transition-colors ${className}`}
    >
      <IconeDeAcao tipo={tipo} />
    </a>
  );
}

/** Botão só com o ícone (com dica e nome acessível). Perigo (excluir) em vermelho ao passar o mouse. */
export function BotaoDeIcone({
  tipo,
  rotulo,
  className = "",
  ...props
}: { tipo: TipoDeAcao; rotulo: string } & Omit<ComponentProps<"button">, "children">) {
  return (
    <button
      type="button"
      title={rotulo}
      aria-label={rotulo}
      {...props}
      className={`text-muted inline-grid h-7 w-7 place-items-center rounded-md transition-colors disabled:opacity-50 ${
        tipo === "excluir"
          ? "hover:bg-danger-soft hover:text-danger"
          : "hover:bg-primary-soft hover:text-primary"
      } ${className}`}
    >
      <IconeDeAcao tipo={tipo} />
    </button>
  );
}

/** Lugar vazio do tamanho de um botão de ícone (alinha as ações de linhas que não têm todas). */
export function EspacoDeIcone() {
  return <span aria-hidden="true" className="inline-block h-7 w-7" />;
}
