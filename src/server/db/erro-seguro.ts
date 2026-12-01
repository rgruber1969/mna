import { PgPreparedQuery } from "drizzle-orm/pg-core";

/**
 * Erros de banco sem dados pessoais (ADR-0007; revisão de segurança 2026-12, M3).
 *
 * O `DrizzleQueryError` monta a mensagem com a consulta E os parâmetros, e o
 * erro do Postgres traz em `detail` o valor que violou a restrição (ex.:
 * "Key (email)=(fulano@...) already exists"). Qualquer `console.error(err)`
 * do Next, do Hono ou de biblioteca escreveria isso no log. Aqui o erro é
 * trocado, na origem, por um que só guarda o tipo e o código do Postgres.
 */
export class ErroDeBanco extends Error {
  readonly code?: string;
  readonly constraint?: string;
  constructor(code?: string, constraint?: string) {
    super(`Erro do banco${code ? ` (${code})` : ""}`);
    this.name = "ErroDeBanco";
    this.code = code;
    this.constraint = constraint;
    // Quem confere `cause.code` (ex.: 23505, chave duplicada) continua funcionando.
    this.cause = { code, constraint };
  }
}

const texto = (v: unknown) => (typeof v === "string" && /^[\w.-]{1,63}$/.test(v) ? v : undefined);

/** Troca erro de consulta por ErroDeBanco (só código e nome da restrição); os demais passam como estão. */
export function limparErroDeBanco(e: unknown): unknown {
  if (!(e instanceof Error) || e instanceof ErroDeBanco) return e;
  const causa = (e as { cause?: unknown }).cause as { code?: unknown; constraint?: unknown } | undefined;
  // DrizzleQueryError (não define `name`): tem `query` e `params`. Erro do pg: tem `severity`.
  const ehConsulta = "params" in e && "query" in e;
  const ehDoPg = "code" in e && "severity" in e;
  if (!ehConsulta && !ehDoPg) return e;
  const origem = ehDoPg ? (e as { code?: unknown; constraint?: unknown }) : (causa ?? {});
  return new ErroDeBanco(texto(origem.code), texto(origem.constraint));
}

let instalado = false;

/** Liga a troca em todas as consultas do Drizzle (chamado por cliente.ts). */
export function instalarErroSeguro(): void {
  if (instalado) return;
  instalado = true;
  const proto = PgPreparedQuery.prototype as unknown as {
    queryWithCache: (...args: unknown[]) => Promise<unknown>;
  };
  const original = proto.queryWithCache;
  proto.queryWithCache = async function (this: unknown, ...args: unknown[]) {
    try {
      return await original.apply(this, args);
    } catch (e) {
      throw limparErroDeBanco(e);
    }
  };
}
