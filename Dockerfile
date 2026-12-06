ARG NODE_BASE=mirror.gcr.io/library/node@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54
FROM node:24-bookworm-slim AS source
WORKDIR /app
ARG NPM_CONFIG_OFFLINE=false
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/globe/package.json packages/globe/package.json
RUN --mount=type=cache,id=yotrip-backend-npm,target=/root/.npm npm ci --prefer-offline --no-audit --no-fund
COPY . .

FROM ${NODE_BASE} AS api-build
WORKDIR /app
ARG NPM_CONFIG_OFFLINE=false
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/globe/package.json packages/globe/package.json
RUN --mount=type=cache,id=yotrip-backend-npm,target=/root/.npm \
    npm ci --workspace @yotrip/api --workspace @yotrip/contracts --prefer-offline --no-audit --no-fund
COPY apps/api apps/api
COPY packages/contracts packages/contracts
RUN chmod a+rx apps/api/migrations && chmod a+r apps/api/migrations/*.sql && npm run build -w @yotrip/contracts && npm run build -w @yotrip/api
RUN --mount=type=cache,id=yotrip-backend-npm,target=/root/.npm \
    npm prune --omit=dev --workspace @yotrip/api --workspace @yotrip/contracts --prefer-offline --no-audit --no-fund

FROM ${NODE_BASE} AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=api-build /app/node_modules ./node_modules
COPY --from=api-build /app/package.json ./package.json
COPY --from=api-build /app/apps/api ./apps/api
COPY --from=api-build /app/packages/contracts ./packages/contracts
USER node
EXPOSE 3000
CMD ["node", "apps/api/dist/main.js"]

FROM source AS web-build
RUN node scripts/deploy/frontend-source.mjs > /app/frontend-source
RUN node scripts/generate/sync-design.mjs --web-only && node scripts/generate/generate-openapi.mjs && npm run build -w @yotrip/contracts && npm run build -w @yotrip/globe && node scripts/generate/sync-globe.mjs --web-only && npm run build -w @yotrip/web

FROM node:24-bookworm-slim AS frontend-release
WORKDIR /app
COPY --from=web-build /app/apps/web/dist ./dist
COPY --from=web-build /app/frontend-source ./frontend-source
COPY scripts/deploy/frontend-release.mjs ./
ENTRYPOINT ["node", "/app/frontend-release.mjs"]

FROM nginx:1.28-alpine AS web
COPY infra/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /app/apps/web/dist /srv/frontend/bootstrap
RUN ln -s bootstrap /srv/frontend/current && mkdir -p /srv/frontend/shared && cp -a /srv/frontend/bootstrap/assets /srv/frontend/shared/assets && mkdir -p /srv/frontend/shared/globe && cp -a /srv/frontend/bootstrap/globe/assets /srv/frontend/shared/globe/assets
EXPOSE 80
