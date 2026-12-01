/**
 * Cabeçalhos de segurança das páginas (revisão de segurança 2026-12, M1;
 * ASVS V3.4). Aplicados pelo proxy (src/proxy.ts) em toda resposta de página;
 * as rotas da API recebem os seus no Hono (api/app.ts).
 *
 * CSP — o que cada fonte libera e por quê:
 * - script-src 'self' 'unsafe-inline': o Next injeta scripts inline (dados
 *   do React) em cada página, e o `cacheComponents` pré-gera as cascas das
 *   páginas no build, sem um nonce por pedido. Nonce exigiria tornar todas as
 *   páginas dinâmicas. Por isso o 'unsafe-inline' fica, e as demais diretivas
 *   limitam o estrago de um XSS: nada de script de outro site, nenhuma
 *   conexão fora da aplicação e do armazenamento, nada de plugin, de <base>,
 *   de formulário para fora nem de iframe da aplicação em outro site.
 *   Desenvolvimento: + 'unsafe-eval' (recarga do Next).
 * - Editor de DOCX (OnlyOffice, ADR-0026): script e iframe do endereço do
 *   editor, só quando configurado.
 * - Armazenamento (ADR-0012): o navegador envia arquivos direto ao S3/R2
 *   pelo link temporário (connect-src).
 * - Prévias: PDF desenhado em canvas e imagens em blob:/data:.
 */

const origem = (url: string | undefined): string | null => {
  if (!url?.trim()) return null;
  try {
    return new URL(url.trim()).origin;
  } catch {
    return null;
  }
};

/** Endereço que os links temporários do armazenamento usam (o mesmo cálculo do SDK S3). */
export function origensDoArmazenamento(ambiente: NodeJS.ProcessEnv = process.env): string[] {
  const bucket = ambiente.S3_BUCKET?.trim();
  const ponto = ambiente.S3_ENDPOINT?.trim();
  const caminho = ambiente.S3_FORCE_PATH_STYLE === "true";
  if (ponto) {
    const base = origem(ponto);
    if (!base) return [];
    if (caminho || !bucket) return [base];
    const u = new URL(base);
    return [`${u.protocol}//${bucket}.${u.host}`, base];
  }
  const regiao = ambiente.S3_REGION?.trim() || "us-east-1";
  return bucket ? [`https://${bucket}.s3.${regiao}.amazonaws.com`, `https://s3.${regiao}.amazonaws.com`] : [];
}

export function politicaDeConteudo(ambiente: NodeJS.ProcessEnv = process.env): string {
  const producao = ambiente.NODE_ENV === "production";
  const editor = origem(ambiente.EDITOR_DOCX_URL);
  const lista = (...x: (string | null | false | undefined)[]) => x.filter(Boolean).join(" ");
  const diretivas: Record<string, string> = {
    "default-src": "'self'",
    "script-src": lista("'self'", "'unsafe-inline'", !producao && "'unsafe-eval'", editor),
    "style-src": "'self' 'unsafe-inline'",
    "img-src": "'self' data: blob:",
    "font-src": "'self' data:",
    "connect-src": lista("'self'", ...origensDoArmazenamento(ambiente), editor, !producao && "ws: wss:"),
    "frame-src": lista("'self'", "blob:", editor),
    "worker-src": "'self' blob:",
    "media-src": "'self' blob:",
    "object-src": "'none'",
    "base-uri": "'none'",
    "form-action": "'self'",
    "frame-ancestors": "'none'",
  };
  const texto = Object.entries(diretivas).map(([k, v]) => `${k} ${v}`);
  if (producao) texto.push("upgrade-insecure-requests");
  return texto.join("; ");
}

/** Recursos do navegador que a aplicação não usa ficam desligados; passkeys só na própria origem. */
const PERMISSOES = [
  "camera=()",
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "usb=()",
  "serial=()",
  "bluetooth=()",
  "magnetometer=()",
  "gyroscope=()",
  "accelerometer=()",
  "browsing-topics=()",
  "publickey-credentials-get=(self)",
  "publickey-credentials-create=(self)",
].join(", ");

/** HSTS só em produção (em http local o navegador ignoraria, e em teste atrapalharia). */
export function cabecalhosComuns(ambiente: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const c: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
  };
  if (ambiente.NODE_ENV === "production")
    c["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  return c;
}

let paginas: Record<string, string> | undefined;

/** Todos os cabeçalhos das páginas (calculados uma vez por processo). */
export function cabecalhosDasPaginas(): Record<string, string> {
  paginas ??= {
    ...cabecalhosComuns(),
    "Content-Security-Policy": politicaDeConteudo(),
    "Permissions-Policy": PERMISSOES,
  };
  return paginas;
}
