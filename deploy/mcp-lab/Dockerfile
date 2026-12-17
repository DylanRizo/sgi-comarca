# syntax=docker/dockerfile:1
# The context is the repository root. Only Dockerfile.dockerignore's allowlist enters the build.
FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS build
WORKDIR /lab
ENV CI=true NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
# Let Prisma select the same OpenSSL 3 engine used by the PostgreSQL stage.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && \
    rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@11.18.0 --activate
COPY . .
RUN pnpm install --frozen-lockfile --prod=false && pnpm db:generate && pnpm --filter @sgi/api... build && pnpm --filter @sgi/ui build
RUN NEXT_PUBLIC_MCP_LAB=true NEXT_PUBLIC_API_URL=https://invalid.test pnpm --filter @sgi/web build && \
    grep -q 'Ensayo de catálogo para ChatGPT' apps/web/.next/server/app/login.html

FROM postgres:18-bookworm@sha256:d61945156bb80d74caf2b77220d826eca2c1bc4e28fc8d9a4b3b7addd490ad3d AS pg
COPY --from=build /usr/local/bin/node /usr/local/bin/node

# No run-time credentials, external database, operational bootstrap or legacy imports.
FROM pg AS schema
COPY --from=build --chown=postgres:postgres /lab /lab
WORKDIR /lab
USER postgres
RUN sh deploy/mcp-lab/schema.sh

FROM build AS runtime_files
RUN pnpm install --prod --offline --frozen-lockfile --filter @sgi/api... && \
    mkdir -p /runtime/apps/web/.next/server/app/account && \
    cp -a apps/web/.next/static /runtime/apps/web/.next/ && \
    cd apps/web/.next/server/app && \
    cp --parents login.html session-expired.html account.html account/chatgpt.html /runtime/apps/web/.next/server/app/
WORKDIR /lab
RUN cp -a node_modules /runtime/ && \
    for pkg in apps/api packages/contracts packages/database packages/alexa-adapter; do \
      mkdir -p /runtime/$pkg && cp -a $pkg/package.json $pkg/dist /runtime/$pkg/ && \
      if [ -d "$pkg/node_modules" ]; then cp -a "$pkg/node_modules" /runtime/$pkg/; fi; \
    done
WORKDIR /runtime
RUN node --input-type=module -e "await import('./apps/api/dist/mcp/lab/catalog.js'); await import('./apps/api/dist/auth/infrastructure/argon2-password-hasher.js')"

FROM pg AS lab
WORKDIR /lab
COPY --from=runtime_files /runtime/ /lab/
COPY --from=schema --chown=postgres:postgres /tmp/empty-lab /lab/empty-lab
COPY deploy/mcp-lab/start.sh /lab/start.sh
USER postgres
RUN --network=none --mount=type=tmpfs,target=/tmp --mount=type=bind,source=deploy/mcp-lab/check.mjs,target=/lab/check.mjs \
    node /lab/check.mjs
EXPOSE 10000
ENTRYPOINT ["/bin/sh", "/lab/start.sh"]
CMD []
