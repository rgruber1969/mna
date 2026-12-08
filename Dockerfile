# Imagens de produção (ADR-0034, regra 1): máquina gratuita da Oracle (ARM,
# Ampere) ou qualquer Linux x86. Montadas pelo docker-compose.producao.yml:
#   - alvo "aplicacao": a aplicação (telas, API, MCP, tarefas);
#   - alvo "copia": a cópia diária do banco (pnpm banco:copia), com o cliente
#     do Postgres 17 (mesma versão do Neon; Debian trixie).

FROM node:22-trixie-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable

FROM base AS dependencias
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml* .npmrc* ./
RUN pnpm install --frozen-lockfile

FROM base AS montagem
WORKDIR /app
COPY --from=dependencias /app/node_modules ./node_modules
COPY . .
# Saída "standalone": só o necessário para rodar (sem o código-fonte inteiro).
ENV NEXT_SAIDA=standalone NODE_ENV=production
# Só para a montagem: alguns módulos exigem a variável ao carregar (nada conecta aqui).
# Os valores reais vêm do .env.producao quando o contêiner roda.
ARG DATABASE_URL=postgresql://montagem:montagem@127.0.0.1:5432/montagem
ARG BETTER_AUTH_SECRET=valor-so-para-a-montagem-da-imagem-000000
RUN pnpm build

# --- Aplicação -------------------------------------------------------------
FROM base AS aplicacao
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 MODELOS_CACHE=/app/.cache/modelos
RUN useradd --system --uid 1001 --home /app aplicacao \
  && mkdir -p /app/.cache/modelos && chown aplicacao /app/.cache/modelos
COPY --from=montagem --chown=aplicacao /app/.next/standalone ./
COPY --from=montagem --chown=aplicacao /app/.next/static ./.next/static
COPY --from=montagem --chown=aplicacao /app/public ./public
USER aplicacao
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

# --- Cópia diária do banco -------------------------------------------------
FROM base AS copia
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends postgresql-client-17 ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --system --uid 1001 --home /app copia
COPY --from=dependencias /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY scripts/banco-copia.mts ./scripts/
COPY src/config/ambiente.ts ./src/config/
COPY src/server/services/cripto/cofre-kms.ts src/server/services/cripto/copia-do-banco.ts ./src/server/services/cripto/
USER copia
ENTRYPOINT ["node_modules/.bin/tsx", "scripts/banco-copia.mts"]
CMD ["gerar"]
