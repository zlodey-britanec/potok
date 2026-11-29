FROM node:22.23.2-bookworm-slim@sha256:43aeff40f4afc22e83f7589a2f37e111cff5ca84529571f1c8415bcc5fcc21b2 AS base
WORKDIR /app

FROM base AS build
# If no compatible better-sqlite3 binary is available, npm builds it on Linux.
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json tsconfig.base.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci --include=dev --no-audit --no-fund
COPY client/ client/
COPY server/ server/
RUN npm run build

FROM build AS tested
COPY vitest.config.ts ./
COPY tests/ tests/
RUN npm test

FROM tested AS production-dependencies
RUN npm prune --omit=dev --no-audit --no-fund \
    && mkdir -p client/node_modules server/node_modules

FROM base AS runtime
ENV NODE_ENV=production \
    DATABASE_PATH=/app/data/app.sqlite
RUN install -d -o 1000 -g 1000 -m 0750 /app/data
COPY --from=production-dependencies /app/node_modules/ ./node_modules/
COPY --from=production-dependencies /app/client/node_modules/ ./client/node_modules/
COPY --from=production-dependencies /app/server/node_modules/ ./server/node_modules/
COPY --from=production-dependencies /app/client/dist/ ./client/dist/
COPY --from=production-dependencies /app/server/dist/ ./server/dist/
USER 1000:1000
EXPOSE 8080
CMD ["node", "server/dist/start.js"]
