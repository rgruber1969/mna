"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type ItemDoMenuDoConsole = { href: string; nome: string };

/**
 * Menu lateral do console da plataforma: poucos itens fixos, sem favoritos
 * nem recolher. No celular vira uma faixa rolável no topo.
 */
export function MenuDoConsole({ itens, rotulo }: { itens: ItemDoMenuDoConsole[]; rotulo: string }) {
  const caminho = usePathname();
  const ativo = (href: string) =>
    href === "/" ? caminho === "/" || caminho.startsWith("/tenants") : caminho.startsWith(href);
  return (
    <nav aria-label={rotulo} className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
      {itens.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={ativo(i.href) ? "page" : undefined}
          className={`${ativo(i.href) ? "bg-primary-soft text-primary font-semibold" : "text-text hover:bg-surface"} shrink-0 rounded-md px-4 py-2.5 text-sm whitespace-nowrap`}
        >
          {i.nome}
        </Link>
      ))}
    </nav>
  );
}
