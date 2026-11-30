# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS workspace
ENV CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/admin/package.json apps/admin/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/bot/package.json apps/bot/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile
COPY apps/api apps/api
COPY apps/admin apps/admin
COPY apps/web apps/web
COPY apps/bot apps/bot
COPY packages/shared packages/shared
COPY apps/mobile/assets/cities.json apps/mobile/assets/cities.json
COPY apps/mobile/assets/prayer_times apps/mobile/assets/prayer_times
RUN pnpm --filter @ehson/shared build

FROM workspace AS api-build
RUN pnpm --filter api build

FROM api-build AS migrate
CMD ["pnpm", "--filter", "api", "prisma", "migrate", "deploy"]

FROM api-build AS api-package
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm --filter api deploy --prod --legacy /release \
    && mkdir -p /release/node_modules/.prisma \
    && cp -a node_modules/.pnpm/@prisma+client*/node_modules/.prisma/client /release/node_modules/.prisma/

FROM base AS api
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001
COPY --from=api-package --chown=node:node /release/node_modules /app/node_modules
COPY --from=api-build --chown=node:node /app/apps/api/dist /app/dist
COPY --from=api-build --chown=node:node /app/apps/api/assets /app/assets
EXPOSE 3001
USER node
CMD ["node", "dist/main.js"]

FROM workspace AS web-build
RUN NEXT_STANDALONE=1 pnpm --filter web build && mkdir -p apps/web/public

FROM base AS web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=web-build --chown=node:node /app/apps/web/.next/standalone /app
COPY --from=web-build --chown=node:node /app/apps/web/.next/static /app/apps/web/.next/static
COPY --from=web-build --chown=node:node /app/apps/web/public /app/apps/web/public
EXPOSE 3000
USER node
CMD ["node", "apps/web/server.js"]

FROM workspace AS admin-build
RUN NEXT_STANDALONE=1 pnpm --filter admin build && mkdir -p apps/admin/public

FROM base AS admin
ENV NODE_ENV=production PORT=3002 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=admin-build --chown=node:node /app/apps/admin/.next/standalone /app
COPY --from=admin-build --chown=node:node /app/apps/admin/.next/static /app/apps/admin/.next/static
COPY --from=admin-build --chown=node:node /app/apps/admin/public /app/apps/admin/public
EXPOSE 3002
USER node
CMD ["node", "apps/admin/server.js"]

FROM workspace AS bot-package
RUN pnpm --filter bot build
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm --filter bot deploy --prod --legacy /release

FROM base AS bot
ENV NODE_ENV=production
COPY --from=bot-package --chown=node:node /release/node_modules /app/node_modules
COPY --from=bot-package --chown=node:node /app/apps/bot/dist /app/dist
COPY --from=workspace --chown=node:node /app/apps/mobile/assets/cities.json /app/prayer-data/cities.json
COPY --from=workspace --chown=node:node /app/apps/mobile/assets/prayer_times /app/prayer-data/prayer_times
ENV PRAYER_DATA_DIR=/app/prayer-data
USER node
CMD ["node", "dist/main.js"]
