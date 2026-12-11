"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { registrarTourAcao } from "@/app/acoes/tour";
import { idsDosPassosDoTour, type IdDoPassoDoTour } from "@/config/tour-guiado";
import type { DadosDoTour, LadoDoTour } from "@/server/services/tour-guiado";

/**
 * Tour guiado do primeiro acesso (V1, 2026-12-07; protótipo
 * docs/design/tour-guiado-v1.html): a tela escurece em volta da área
 * explicada e um balão mostra o passo, com Voltar, Próximo e Pular tour.
 * Teclado: Enter ou → avança, ← volta, Esc pula. Clicar fora não fecha.
 * No celular o balão vira cartão no rodapé e, nos passos do menu, a gaveta
 * abre sozinha. O passo em andamento fica na sessão do navegador para
 * continuar depois de abrir o negócio (passo "Documentos").
 */

type Passo = { id: IdDoPassoDoTour; alvo: string; rota: string | null };
type Estado = { lado: LadoDoTour; passos: Passo[]; i: number };

const CHAVE = "mna:tour";
/** Já terminou nesta sessão do navegador (a tela inicial em cache não reabre o tour). */
const FIM = "mna:tour-fim";
const LARGURA = 320;

const ALVOS: Record<IdDoPassoDoTour, string> = {
  painel: '[data-tour="painel"]',
  menu: '[data-tour="menu"]',
  negocios: '[data-tour="item-negocios"]',
  documentos: '[id="aba-documentos"]',
  mensagens: '[data-tour="mensagens"]',
  busca: '[data-tour="busca"]',
  conta: '[data-tour="conta"]',
};

/** Passos de cada lado; sem acesso à área, o passo é omitido (o contador se ajusta). */
export function passosDoTour(d: Pick<DadosDoTour, "lado" | "negocioId" | "veNegocios">): Passo[] {
  return idsDosPassosDoTour(d).map((id) => ({
    id,
    alvo: ALVOS[id],
    rota:
      id === "documentos"
        ? `/negocios/${d.negocioId}?aba=documentos`
        : id === "painel" || id === "menu" || id === "negocios"
          ? "/"
          : null,
  }));
}

const ler = (): Estado | null => {
  try {
    return JSON.parse(sessionStorage.getItem(CHAVE) ?? "null");
  } catch {
    return null;
  }
};

/** Primeiro elemento visível do alvo (o mesmo item pode estar nos Favoritos e no grupo). */
function localizar(seletor: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(seletor)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth) return el;
  }
  return null;
}

const abrirGaveta = (aberta: boolean) =>
  window.dispatchEvent(new CustomEvent("mna:tour-menu", { detail: aberta }));

export function TourGuiado({ inicial }: { inicial?: DadosDoTour }) {
  const t = useTranslations("tour");
  const tc = useTranslations("cabecalho");
  const router = useRouter();
  const caminho = usePathname();
  const [estado, setEstado] = useState<Estado | null>(null);
  const [caixa, setCaixa] = useState<DOMRect | null>(null);
  const [altura, setAltura] = useState(200);
  // Largura real: "w-80" segue o tamanho de fonte do navegador (fonte maior, balão mais largo).
  const [largura, setLargura] = useState(LARGURA);
  /** Área visível da tela (no celular, a página pode ser mais larga que ela). */
  const [tela, setTela] = useState({ x: 0, y: 0, w: 1024, h: 768 });
  const [, iniciar] = useTransition();
  const balao = useRef<HTMLDivElement>(null);
  const principal = useRef<HTMLButtonElement>(null);

  // Começa (primeiro acesso ou "Ver o tour de novo") ou continua o tour da sessão.
  useEffect(() => {
    const espera = setTimeout(comecar, 0);
    return () => clearTimeout(espera);
    function comecar() {
      const salvo = ler();
      if (salvo) return setEstado(salvo);
      if (!inicial) return;
      const url = new URL(window.location.href);
      const rever = url.searchParams.get("tour") === "1";
      if (rever) {
        url.searchParams.delete("tour");
        window.history.replaceState(null, "", url);
        sessionStorage.removeItem(FIM);
        iniciar(() => registrarTourAcao("reiniciado"));
      }
      if (rever || (inicial.automatico && !sessionStorage.getItem(FIM)))
        setEstado({ lado: inicial.lado, passos: passosDoTour(inicial), i: 0 });
    }
  }, [inicial]);

  useEffect(() => {
    if (estado) sessionStorage.setItem(CHAVE, JSON.stringify(estado));
  }, [estado]);

  const passo = estado ? estado.passos[estado.i] : null;

  const encerrar = useCallback((evento: "concluido" | "pulado") => {
    sessionStorage.removeItem(CHAVE);
    sessionStorage.setItem(FIM, "1");
    abrirGaveta(false);
    setEstado(null);
    iniciar(() => registrarTourAcao(evento));
  }, []);

  const ir = useCallback(
    (passoDe: number) =>
      setEstado((e) => {
        if (!e) return e;
        const i = e.i + passoDe;
        if (i < 0) return e;
        if (i >= e.passos.length) {
          encerrar("concluido");
          return null;
        }
        return { ...e, i };
      }),
    [encerrar],
  );

  // Vai à tela do passo (negócio no passo "Documentos"; painel nos primeiros).
  useEffect(() => {
    if (!passo?.rota) return;
    const destino = passo.rota.split("?")[0];
    if (caminho !== destino) router.push(passo.rota);
  }, [passo, caminho, router]);

  // Celular: a gaveta do menu abre nos passos do menu e fecha nos outros.
  useEffect(() => {
    if (passo && window.matchMedia("(max-width: 767px)").matches)
      abrirGaveta(passo.id === "menu" || passo.id === "negocios");
  }, [passo]);

  // Acompanha a área visível (rolagem, zoom e giro do celular).
  useEffect(() => {
    const vv = window.visualViewport;
    const ver = () =>
      setTela(
        vv
          ? { x: vv.offsetLeft, y: vv.offsetTop, w: vv.width, h: vv.height }
          : { x: 0, y: 0, w: document.documentElement.clientWidth, h: window.innerHeight },
      );
    const espera = setTimeout(ver, 0);
    vv?.addEventListener("resize", ver);
    vv?.addEventListener("scroll", ver);
    window.addEventListener("resize", ver);
    return () => {
      clearTimeout(espera);
      vv?.removeEventListener("resize", ver);
      vv?.removeEventListener("scroll", ver);
      window.removeEventListener("resize", ver);
    };
  }, []);
  const celular = tela.w < 640;

  // Acompanha a área do passo (rolagem, gaveta abrindo, tela mudando); sem a área, pula o passo.
  useEffect(() => {
    if (!passo || !estado) return;
    const destino = passo.rota?.split("?")[0];
    if (destino && caminho !== destino) return;
    let quadro = 0;
    let rolou = false;
    const inicio = performance.now();
    let primeiro = true;
    const seguir = () => {
      const el = localizar(passo.alvo);
      if (primeiro && !el) setCaixa(null);
      primeiro = false;
      if (el) {
        if (!rolou) {
          rolou = true;
          // No celular o cartão ocupa o rodapé: a área vai para o centro.
          el.scrollIntoView({
            block: (window.visualViewport?.width ?? window.innerWidth) < 640 ? "center" : "nearest",
          });
        }
        const r = el.getBoundingClientRect();
        setCaixa((c) =>
          c && c.x === r.x && c.y === r.y && c.width === r.width && c.height === r.height ? c : r,
        );
      } else if (
        performance.now() - inicio > 15000 ||
        // A área existe mas está escondida (ex.: busca no celular): omite logo.
        (document.querySelector(passo.alvo) && performance.now() - inicio > 600)
      ) {
        setEstado((e) => {
          if (!e) return e;
          const passos = e.passos.filter((_, k) => k !== e.i);
          if (!passos.length) return null;
          return { ...e, passos, i: Math.min(e.i, passos.length - 1) };
        });
        return;
      }
      quadro = requestAnimationFrame(seguir);
    };
    quadro = requestAnimationFrame(seguir);
    return () => cancelAnimationFrame(quadro);
  }, [passo, estado, caminho]);

  const localizado = caixa !== null;
  useLayoutEffect(() => {
    if (balao.current) {
      setAltura(balao.current.offsetHeight);
      setLargura(balao.current.offsetWidth);
    }
  }, [passo, localizado, celular]);

  useEffect(() => {
    principal.current?.focus({ preventScroll: true });
  }, [passo, localizado]);

  // Teclado: Enter ou → avança, ← volta, Esc pula; o Tab fica dentro do balão.
  useEffect(() => {
    if (!estado) return;
    const tecla = (e: KeyboardEvent) => {
      const noBotao =
        (e.target as HTMLElement)?.closest?.("button") && balao.current?.contains(e.target as Node);
      if (e.key === "Escape") {
        e.preventDefault();
        encerrar("pulado");
      } else if (e.key === "ArrowRight" || (e.key === "Enter" && !noBotao)) {
        e.preventDefault();
        ir(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        ir(-1);
      } else if (e.key === "Tab" && balao.current) {
        const focaveis = [...balao.current.querySelectorAll<HTMLElement>("button")];
        const i = focaveis.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        focaveis[(i + (e.shiftKey ? -1 : 1) + focaveis.length) % focaveis.length]?.focus();
      }
    };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, [estado, ir, encerrar]);

  if (!estado || !passo) return null;
  const total = estado.passos.length;
  const ultimo = estado.i === total - 1;
  const folga = passo.id === "menu" ? 0 : 4;
  const caixaComFolga = caixa && {
    left: caixa.left - folga,
    top: caixa.top - folga,
    width: caixa.width + folga * 2,
    height: caixa.height + folga * 2,
  };

  // Posição do balão: ao lado do menu; abaixo das outras áreas (acima, se não couber).
  let posicao: React.CSSProperties | undefined;
  if (celular || !caixaComFolga) {
    // Cartão no rodapé da área visível.
    posicao = {
      left: tela.x + 12,
      width: tela.w - 24,
      top: Math.max(tela.y + 8, tela.y + tela.h - altura - 12),
    };
  } else {
    const vw = Math.min(tela.w, document.documentElement.clientWidth);
    const vh = tela.h;
    const ladoDoMenu =
      (passo.id === "menu" || passo.id === "negocios") && caixaComFolga.left + caixaComFolga.width < 400;
    if (ladoDoMenu) {
      const topo = passo.id === "menu" ? caixaComFolga.top + 120 : caixaComFolga.top - 8;
      posicao = {
        left: caixaComFolga.left + caixaComFolga.width + 18,
        top: Math.min(Math.max(8, topo), vh - altura - 8),
      };
    } else {
      const abaixo = caixaComFolga.top + caixaComFolga.height + 16;
      const top = abaixo + altura > vh - 8 ? Math.max(8, caixaComFolga.top - 16 - altura) : abaixo;
      posicao = { left: Math.min(Math.max(8, caixaComFolga.left + 16), vw - largura - 8), top };
    }
  }

  const mac = /Mac|iPhone|iPad/.test(navigator.userAgent);
  const textos = `passos.${estado.lado}.${passo.id}`;
  return (
    <>
      {/* Clicar fora não fecha o tour (só "Pular tour" ou Esc). */}
      <div className="fixed inset-0 z-[70]" aria-hidden="true" />
      <div
        aria-hidden="true"
        className="outline-accent pointer-events-none fixed z-[71] rounded-[10px] outline-2 outline-offset-[3px] transition-all duration-[350ms] ease-out motion-reduce:transition-none"
        style={
          caixaComFolga
            ? {
                ...caixaComFolga,
                boxShadow: "0 0 0 9999px color-mix(in srgb, var(--backdrop) 64%, transparent)",
              }
            : {
                inset: 0,
                outline: "none",
                background: "color-mix(in srgb, var(--backdrop) 64%, transparent)",
              }
        }
      />
      <div
        key={`${passo.id}-${caixa === null}`}
        ref={balao}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-passo tour-titulo"
        aria-describedby="tour-texto"
        style={posicao}
        className={`bg-background text-text shadow-cartao fixed z-[72] animate-[entrada-suave_250ms_ease-out] rounded-xl px-4 pt-4 pb-3 text-sm motion-reduce:animate-[entrada-suave_150ms_linear] ${celular || !caixaComFolga ? "" : "w-80"} ${caixa === null ? "invisible" : ""}`}
      >
        <p id="tour-passo" className="text-muted text-xs font-bold tracking-wide uppercase">
          {t("passo", { n: estado.i + 1, total })}
        </p>
        <div className="bg-surface mt-1.5 mb-2.5 h-1 overflow-hidden rounded-sm" aria-hidden="true">
          <div
            className="bg-primary h-full transition-[width] duration-300 motion-reduce:transition-none"
            style={{ width: `${((estado.i + 1) / total) * 100}%` }}
          />
        </div>
        <h2 id="tour-titulo" className="text-primary mb-1 text-base leading-snug font-bold">
          {t(`${textos}.titulo`)}
        </h2>
        <p id="tour-texto" className="mb-3 leading-relaxed">
          {t(`${textos}.texto`, { atalho: mac ? tc("atalhoMac") : tc("atalho") })}
        </p>
        <div className="flex items-center gap-2">
          {estado.i > 0 && (
            <button
              type="button"
              onClick={() => ir(-1)}
              className="border-primary text-primary bg-background h-11 rounded-lg border-[1.5px] px-4 text-sm font-bold sm:h-9"
            >
              {t("voltar")}
            </button>
          )}
          {!ultimo && (
            <button
              type="button"
              onClick={() => encerrar("pulado")}
              className="text-muted hover:text-text h-11 px-1 text-xs font-semibold underline sm:h-9"
            >
              {t("pular")}
            </button>
          )}
          <button
            ref={principal}
            type="button"
            onClick={() => ir(1)}
            className="bg-cta text-cta-foreground ml-auto h-11 rounded-lg px-4 text-sm font-bold sm:h-9"
          >
            {ultimo ? t("concluir") : t("proximo")}
          </button>
        </div>
        {estado.i === 0 && !celular && <p className="text-muted mt-2 text-[11px]">{t("dicaTeclado")}</p>}
      </div>
    </>
  );
}
