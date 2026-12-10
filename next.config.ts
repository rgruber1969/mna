import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// Idiomas (ADR-0020): configuração em src/i18n/request.ts.
const comIdiomas = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // Produção restrita (ADR-0034): a imagem do contêiner usa a saída "standalone" (Dockerfile).
  ...(process.env.NEXT_SAIDA === "standalone" ? { output: "standalone" as const } : {}),
  cacheComponents: true,
  partialPrefetching: true,
  // O estado das telas vai no endereço (negócio aberto, aba, filtros, busca). Para ele não
  // vazar para outros sites pelo cabeçalho Referer, o endereço completo só vai a páginas da
  // própria aplicação (ASVS V3.4.5).
  async headers() {
    return [
      { source: "/:caminho*", headers: [{ key: "Referrer-Policy", value: "same-origin" }] },
      // Envio para fora (página pública com token no endereço): sem cache, sem referenciador, sem indexação.
      {
        source: "/e/:caminho*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
  // OCR local (ADR-0029): o tesseract.js abre processos de trabalho (worker_threads) com arquivos do
  // próprio pacote; empacotado, ele não os acha. O pacote de português (.traineddata) é lido do disco.
  serverExternalPackages: ["tesseract.js", "@huggingface/transformers", "onnxruntime-node"],
  // Página de referência da API (Scalar): o script do navegador é lido do pacote pela rota da API.
  // OCR: motor WASM e idioma português acompanham todas as rotas (leitura no envio e na tarefa).
  outputFileTracingIncludes: {
    "/api/[[...rota]]": ["./node_modules/@scalar/api-reference/dist/browser/standalone.js"],
    // Página Documentação do console: lê os próprios arquivos de docs/ (fonte única).
    "/console/documentacao": ["./docs/decisions/*.md", "./docs/projeto/*.md"],
    "/**": [
      "./node_modules/@tesseract.js-data/por/4.0.0_best_int/**",
      "./node_modules/tesseract.js/**",
      "./node_modules/.pnpm/tesseract.js-core@*/node_modules/tesseract.js-core/**",
    ],
  },
  // O caminho montado em tempo de execução (fontes.ts) faz o Next levar docs/ inteira; na
  // imagem só ficam decisions/ e projeto/ (relatórios de segurança, marca etc. não vão).
  outputFileTracingExcludes: {
    "/**": [
      "./docs/{claude,design,integracao,marca,seguranca}/**",
      "./docs/projeto/juridico/**",
      "./docs/*.md",
    ],
  },
  // Envios por server action: foto da conta (até 2 MB) e anexos do cadastro (até 10 MB).
  experimental: {
    serverActions: { bodySizeLimit: "11mb" },
    // Cache em disco do Turbopack no desenvolvimento desligado: neste Windows ele
    // entrava num ciclo de "restart" (página recarregando sem parar).
    turbopackFileSystemCacheForDev: false,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default comIdiomas(nextConfig);
