# syntax=docker/dockerfile:1
# Image de l'app recettes, en deux cibles :
#   - api : NestJS (API + temps réel), données dans /data, sauvegardes dans /backups
#   - web : Caddy, sert le build du front et relaie /api vers l'API, HTTPS automatique
# Utilisée par deploy/docker-compose.yml (voir le README, « Mise en ligne »).

ARG NODE_VERSION=22

# Image complète (python3, make, g++) pour les scripts d'installation des
# modules natifs comme better-sqlite3 ; seule l'image finale est allégée.
FROM node:${NODE_VERSION}-bookworm AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /src
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
RUN pnpm build
# Dépendances de production de l'API seules (le paquet partagé est copié dedans).
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter @recettes/api deploy --prod --legacy /tmp/api \
 && mkdir /out \
 && cd /tmp/api && cp -r package.json node_modules /out/ \
 && cd /src/apps/api && cp -r dist drizzle /out/

FROM node:${NODE_VERSION}-bookworm-slim AS api
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    BACKUP_DIR=/backups \
    TZ=Europe/Paris
WORKDIR /app
RUN mkdir -p /data /backups && chown node:node /data /backups
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/main.js"]

FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/apps/web/dist /srv
