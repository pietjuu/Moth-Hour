# Moth Hour web client: built with Node, served by nginx running as an unprivileged user.
# Base images are pinned by version and by multi-arch digest (linux/amd64 and linux/arm64).
ARG NODE_IMAGE=node:26.15.0-alpine3.25@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.30.6-alpine-slim@sha256:5d8bb9437d74a600ec5dbf90c035451c724dc33eac8d3a71078f6f8612c345f6

# ---- deps: exactly what package-lock.json pins ----
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
RUN chown node:node /app
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---- dev: Vite dev server with hot reload; compose.dev.yaml bind-mounts the source ----
FROM deps AS dev
COPY --chown=node:node . .
EXPOSE 5173
HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:5173/ || exit 1
CMD ["npm", "run", "dev"]

# ---- test: type-check and unit tests (docker build --target test ./client) ----
FROM deps AS test
COPY --chown=node:node . .
RUN npm run typecheck && npm test

# ---- build: production bundle ----
FROM deps AS build
COPY --chown=node:node . .
RUN npm run build

# ---- runtime: static files only, no Node ----
FROM ${NGINX_IMAGE} AS runtime
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
# The base image already runs as user 101 (nginx) and listens on 8080.
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
