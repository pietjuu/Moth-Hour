# Moth Hour leaderboard API: Fastify on Node LTS with the built-in node:sqlite module,
# so no native addon has to compile on the Raspberry Pi. Node 26 runs the TypeScript
# sources directly (type stripping); tsc only type-checks.
# The base image is pinned by version and by multi-arch digest (linux/amd64 and linux/arm64).
ARG NODE_IMAGE=node:26.15.0-alpine3.25@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e

FROM ${NODE_IMAGE} AS base
WORKDIR /app
# compose mounts the named volume at /data; a new volume copies this ownership.
RUN mkdir -p /data && chown node:node /app /data
USER node

# ---- prod-deps: runtime dependencies only ----
FROM base AS prod-deps
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# ---- deps: everything, including the type-checker and test runner ----
FROM base AS deps
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---- dev: restarts on file changes; compose.dev.yaml bind-mounts the source ----
FROM deps AS dev
COPY --chown=node:node . .
ENV NODE_ENV=development HOST=0.0.0.0 PORT=3000 DB_PATH=/data/scores-dev.sqlite
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --start-period=30s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1
CMD ["npm", "run", "dev"]

# ---- test: type-check and unit tests (docker build --target test ./api) ----
FROM deps AS test
COPY --chown=node:node . .
RUN npm run typecheck && npm test

# ---- runtime: production dependencies and sources, owned by root and read-only for the app ----
FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DB_PATH=/data/scores.sqlite
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --start-period=20s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "src/server.ts"]
