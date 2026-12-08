"use client";

import { Fragment, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { Bloco, ItemDeLista } from "@/server/services/documentacao/markdown";

/** Trechos em linha: `código`, **negrito**, _itálico_ e [texto](endereço). Sem HTML cru. */
export function EmLinha({ texto }: { texto: string }) {
  const partes: ReactNode[] = [];
  const padrao = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|(^|[\s(])_([^_]+)_(?=[\s).,;:]|$)/g;
  let ultimo = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = padrao.exec(texto))) {
    if (m.index > ultimo) partes.push(texto.slice(ultimo, m.index));
    if (m[1] !== undefined)
      partes.push(
        <code key={n++} className="bg-surface rounded px-1 font-mono text-[0.85em]">
          {m[1]}
        </code>,
      );
    else if (m[2] !== undefined)
      partes.push(
        <strong key={n++} className="text-text font-semibold">
          <EmLinha texto={m[2]} />
        </strong>,
      );
    else if (m[3] !== undefined) {
      const externo = /^https?:\/\//.test(m[4]!);
      partes.push(
        externo ? (
          <a
            key={n++}
            href={m[4]}
            target="_blank"
            rel="noreferrer noopener"
            className="text-primary underline"
          >
            {m[3]}
          </a>
        ) : (
          <span key={n++} className="text-primary">
            {m[3]}
          </span>
        ),
      );
    } else {
      partes.push(m[5]);
      partes.push(<em key={n++}>{m[6]}</em>);
    }
    ultimo = m.index + m[0].length;
  }
  if (ultimo < texto.length) partes.push(texto.slice(ultimo));
  return <>{partes}</>;
}

export function CodigoComCopia({ texto }: { texto: string }) {
  const t = useTranslations("documentacao");
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="bg-surface my-2 rounded-md">
      <div className="flex justify-end px-2 pt-1.5">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(texto).then(() => {
              setCopiado(true);
              setTimeout(() => setCopiado(false), 1500);
            });
          }}
          className="text-primary text-xs font-semibold"
        >
          {copiado ? t("copiado") : t("copiar")}
        </button>
      </div>
      <pre className="overflow-x-auto px-3 pt-1 pb-3 font-mono text-xs leading-relaxed whitespace-pre">
        {texto}
      </pre>
    </div>
  );
}

export function ListaMd({ itens, ordenada = false }: { itens: ItemDeLista[]; ordenada?: boolean }) {
  const Tag = ordenada ? "ol" : "ul";
  return (
    <Tag className={`${ordenada ? "list-decimal" : "list-disc"} my-1 space-y-1 pl-5`}>
      {itens.map((i, n) => (
        <li key={n} className={i.marcado !== null ? "list-none" : undefined}>
          {i.marcado !== null && (
            <span
              aria-hidden
              className={`mr-1.5 -ml-5 inline-block w-4 ${i.marcado ? "text-success" : "text-muted"}`}
            >
              {i.marcado ? "☑" : "☐"}
            </span>
          )}
          <EmLinha texto={i.texto} />
          {i.codigos?.map((c, k) => (
            <CodigoComCopia key={k} texto={c} />
          ))}
          {i.filhos.length > 0 && <ListaMd itens={i.filhos} />}
        </li>
      ))}
    </Tag>
  );
}

/** Desenha os blocos lidos pelo servidor (títulos, parágrafos, listas, tabelas, código). */
export function Markdown({ blocos }: { blocos: Bloco[] }) {
  return (
    <div className="text-text space-y-2 text-sm leading-relaxed">
      {blocos.map((b, n) => (
        <Fragment key={n}>
          {b.tipo === "titulo" &&
            (b.nivel <= 2 ? (
              <h3 className="text-text pt-2 text-base font-bold">
                <EmLinha texto={b.texto} />
              </h3>
            ) : (
              <h4 className="text-text pt-1 text-sm font-bold">
                <EmLinha texto={b.texto} />
              </h4>
            ))}
          {b.tipo === "paragrafo" && (
            <p>
              <EmLinha texto={b.texto} />
            </p>
          )}
          {b.tipo === "citacao" && (
            <p className="border-primary bg-primary-soft rounded-r border-l-4 px-3 py-2">
              <EmLinha texto={b.texto} />
            </p>
          )}
          {b.tipo === "lista" && <ListaMd itens={b.itens} ordenada={b.ordenada} />}
          {b.tipo === "codigo" && <CodigoComCopia texto={b.texto} />}
          {b.tipo === "tabela" && <TabelaMd cabecalho={b.cabecalho} linhas={b.linhas} />}
        </Fragment>
      ))}
    </div>
  );
}

export function TabelaMd({
  cabecalho,
  linhas,
  destaque,
}: {
  cabecalho: string[];
  linhas: string[][];
  /** Índice da coluna destacada. */
  destaque?: number;
}) {
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="bg-primary-soft text-primary">
          <tr>
            {cabecalho.map((c, i) => (
              <th
                key={i}
                className={`px-3 py-2 font-semibold first:rounded-l-md last:rounded-r-md ${i === destaque ? "bg-primary text-primary-foreground" : ""}`}
              >
                <EmLinha texto={c} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, n) => (
            <tr key={n} className="border-border border-b last:border-0">
              {l.map((c, i) => (
                <td
                  key={i}
                  className={`px-3 py-2 align-top ${i === 0 ? "text-text font-semibold" : ""} ${i === destaque ? "bg-primary-soft" : ""}`}
                >
                  <EmLinha texto={c} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
