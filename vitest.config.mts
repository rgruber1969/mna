import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

try {
  process.loadEnvFile();
} catch {
  // Sem .env: variáveis vêm do ambiente (ex.: CI).
}

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.ts"],
    exclude: ["e2e/**", "node_modules/**"],
    environment: "node",
    // Testes de banco usam o banco de testes, nunca o da aplicação.
    env: {
      DATABASE_URL: process.env.DATABASE_URL_TESTE ?? "",
      // Os testes de cada serviço não repetem a confirmação recente; confirmacao-recente.test.ts a liga de volta.
      CONFIRMACAO_RECENTE_DESLIGADA: "sim",
    },
    fileParallelism: false,
    // Fluxos completos com banco levam ~2 s sozinhos e passam de 5 s com a máquina ocupada.
    testTimeout: 30_000,
  },
});
