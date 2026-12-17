# Rentstar on Railway (or any Docker host): web + relayer + keeper in ONE container, because the web
# reads files the two loops write (logs/heartbeat-*.json, logs/keeper.jsonl, logs/passkey-vaults.json).
# Mount a volume at /app/logs to keep them across deploys (Railway mounts volumes at runtime only).
# Secrets come from service variables (RELAYER_SECRET, KEEPER_SECRET, AGENT_SECRET, ...): never baked
# into the image, never ADMIN / TENANT / LANDLORD (scripts/railway-start.sh unsets them).
FROM node:22-bookworm-slim

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# Same pnpm as local development (README); no packageManager field in package.json.
RUN npm install -g pnpm@11.5.2

COPY . .
RUN pnpm install --frozen-lockfile

# Bindings dist/ is gitignored (README quick start), then the production Next build.
# NEXT_PUBLIC_* values have defaults in the code; pass them as build ARGs only to override.
ARG NEXT_PUBLIC_TESTNET_RPC_URL
RUN pnpm bindings:build && pnpm --filter @rentstar/web build

ENV NODE_ENV=production
# Windows checkouts may carry CRLF; bash would choke on it.
RUN sed -i 's/\r$//' scripts/railway-start.sh

EXPOSE 3000
CMD ["bash", "scripts/railway-start.sh"]
