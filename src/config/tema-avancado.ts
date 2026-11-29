import {
  CONTRASTE_GRAFICO,
  CONTRASTE_TEXTO,
  contraste,
  corValida,
  type Cores,
  variaveisDoTema,
  variaveisDoTemaEscuro,
} from "./marca";

/**
 * Editor completo de tema, "modo avançado" (ADR-0025): lista fechada de
 * tokens semânticos de cor, um valor para o tema claro e outro para o
 * escuro, só no formato #RRGGBB, com contraste verificado. As cores de
 * situação (perigo, aviso, sucesso) continuam fixas.
 */

export const TOKENS_DO_TEMA = [
  "background",
  "surface",
  "text",
  "text-muted",
  "border",
  "border-campo",
  "primary",
  "primary-foreground",
  "accent",
  "accent-foreground",
  "cta",
  "cta-foreground",
] as const;
export type TokenDoTema = (typeof TOKENS_DO_TEMA)[number];
export type ModoDoTema = "claro" | "escuro";
export type TemaAvancado = Record<ModoDoTema, Partial<Record<TokenDoTema, string>>>;

/** Valores padrão (espelham `src/app/globals.css`). */
export const PADRAO_DO_TEMA: Record<ModoDoTema, Record<TokenDoTema, string>> = {
  claro: {
    background: "#ffffff",
    surface: "#dde3eb",
    text: "#0f172a",
    "text-muted": "#5e6470",
    border: "#d2d8e1",
    "border-campo": "#8a94a6",
    primary: "#123e7a",
    "primary-foreground": "#ffffff",
    accent: "#5e8fd3",
    "accent-foreground": "#ffffff",
    cta: "#c05600",
    "cta-foreground": "#ffffff",
  },
  escuro: {
    background: "#1f2a42",
    surface: "#04070d",
    text: "#e6e9f0",
    "text-muted": "#aeb7c8",
    border: "#4a5a7a",
    "border-campo": "#6b7d9e",
    primary: "#8fb3ea",
    "primary-foreground": "#0b1220",
    accent: "#8fb3ea",
    "accent-foreground": "#0b1220",
    cta: "#fb8a4c",
    "cta-foreground": "#1a0d05",
  },
};

/** Ponto de partida do modo avançado: padrão + o que o modo simples já define. */
export function baseDoTema(cores: Partial<Cores>): Record<ModoDoTema, Record<TokenDoTema, string>> {
  const de = (v: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(v)
        .filter(([k]) => (TOKENS_DO_TEMA as readonly string[]).includes(k.slice(2)))
        .map(([k, valor]) => [k.slice(2), valor]),
    );
  return {
    claro: { ...PADRAO_DO_TEMA.claro, ...de(variaveisDoTema(cores)) },
    escuro: { ...PADRAO_DO_TEMA.escuro, ...de(variaveisDoTemaEscuro(cores)) },
  };
}

/** Pares verificados: [frente, fundo, mínimo]. */
export const PARES_DO_TEMA: [TokenDoTema, TokenDoTema, number][] = [
  ["text", "background", CONTRASTE_TEXTO],
  ["text", "surface", CONTRASTE_TEXTO],
  ["text-muted", "background", CONTRASTE_TEXTO],
  ["primary-foreground", "primary", CONTRASTE_TEXTO],
  // A secundária é usada em elementos gráficos e etiquetas (ADR-0010): 3:1.
  ["accent-foreground", "accent", CONTRASTE_GRAFICO],
  ["cta-foreground", "cta", CONTRASTE_TEXTO],
  ["primary", "background", CONTRASTE_TEXTO],
  ["border-campo", "background", CONTRASTE_GRAFICO],
];

export type ProblemaDoTema = {
  modo: ModoDoTema;
  frente: TokenDoTema;
  fundo: TokenDoTema;
  razao: number;
  minimo: number;
};

/** Tema completo (com a base) e os problemas de formato e contraste. */
export function conferirTema(
  tema: unknown,
  cores: Partial<Cores>,
): {
  tema: TemaAvancado;
  completo: Record<ModoDoTema, Record<TokenDoTema, string>>;
  problemas: ProblemaDoTema[];
  formatoInvalido: boolean;
} {
  const base = baseDoTema(cores);
  const limpo: TemaAvancado = { claro: {}, escuro: {} };
  let formatoInvalido = false;
  const entrada = (tema ?? {}) as Partial<Record<ModoDoTema, Record<string, unknown>>>;
  for (const modo of ["claro", "escuro"] as const) {
    for (const [k, v] of Object.entries(entrada[modo] ?? {})) {
      if (!(TOKENS_DO_TEMA as readonly string[]).includes(k)) continue;
      const cor = String(v ?? "")
        .trim()
        .toLowerCase();
      if (!cor) continue;
      if (!corValida(cor)) {
        formatoInvalido = true;
        continue;
      }
      limpo[modo][k as TokenDoTema] = cor;
    }
  }
  const completo = {
    claro: { ...base.claro, ...limpo.claro },
    escuro: { ...base.escuro, ...limpo.escuro },
  };
  const problemas: ProblemaDoTema[] = [];
  for (const modo of ["claro", "escuro"] as const)
    for (const [frente, fundo, minimo] of PARES_DO_TEMA) {
      const razao = contraste(completo[modo][frente], completo[modo][fundo]);
      if (razao < minimo) problemas.push({ modo, frente, fundo, razao: Math.round(razao * 10) / 10, minimo });
    }
  return { tema: limpo, completo, problemas, formatoInvalido };
}

/** CSS do modo avançado (vem depois do CSS do modo simples e o sobrescreve). */
export function cssDoTemaAvancado(tema: TemaAvancado | null | undefined): string {
  if (!tema) return "";
  const bloco = (seletor: string, v: Partial<Record<TokenDoTema, string>>) => {
    const linhas = Object.entries(v)
      .filter(([k, cor]) => (TOKENS_DO_TEMA as readonly string[]).includes(k) && corValida(cor))
      .map(([k, cor]) => `--${k}:${cor}`);
    return linhas.length ? `${seletor}{${linhas.join(";")}}` : "";
  };
  return (
    bloco(
      ':root,:root[data-tema="escuro"][data-menu-invertido="sim"] [data-menu-lateral]',
      tema.claro ?? {},
    ) +
    bloco(
      ':root[data-tema="escuro"],:root[data-tema="claro"][data-menu-invertido="sim"] [data-menu-lateral]',
      tema.escuro ?? {},
    )
  );
}
