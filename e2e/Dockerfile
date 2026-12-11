# Public runner for the guide specs: Node 22, pnpm, Postgres server, Playwright Chromium and its OS libraries.
# Build context is the repo root (with submodules): docker compose -p pskf-guides -f e2e/docker-compose.yml build
FROM node:22-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql postgresql-client git curl ca-certificates procps python3 \
 && rm -rf /var/lib/apt/lists/* \
 && corepack enable && corepack prepare pnpm@10.11.1 --activate \
 && npx -y playwright@1.65.2 install-deps chromium \
 && rm -rf /var/lib/apt/lists/*
# Postgres refuses to run as root; the stack runs as the image's non-root "node" user (uid 1000).
COPY --chown=node:node . /work
USER node
WORKDIR /work
RUN (cd store/upstream && pnpm install --frozen-lockfile) && pnpm install --frozen-lockfile \
 && npx playwright install chromium
CMD ["sleep", "infinity"]
