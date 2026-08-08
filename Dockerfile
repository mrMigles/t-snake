# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS build
WORKDIR /workspace
RUN corepack enable && corepack prepare pnpm@11.17.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json eslint.config.js ./
COPY apps/client/package.json apps/client/package.json
COPY apps/server/package.json apps/server/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --frozen-lockfile
COPY apps apps
COPY packages packages
RUN pnpm build && pnpm deploy --filter @snake/server --prod --legacy /output/server

FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    CLIENT_DIST_PATH=/app/client
WORKDIR /app/server
COPY --from=build --chown=node:node /output/server ./
COPY --from=build --chown=node:node /workspace/apps/client/dist /app/client
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD wget -q -O - http://127.0.0.1:3000/health >/dev/null || exit 1
CMD ["node", "dist/index.js"]
