# ============================================================
# Inko — image de production (multi-stage, node:22-alpine LTS)
# ============================================================
# Le contexte de build est la RACINE du dépôt : on a besoin du
# backend (server/) ET du frontend statique (*.html, assets/…).

# ── Stage 1 : dépendances backend (cache des node_modules) ──
# Image épinglée par empreinte (Scorecard « Pinned-Dependencies ») : le tag
# `22-alpine` bouge à chaque publication, l'empreinte non. Dependabot
# (écosystème docker) propose la nouvelle empreinte quand le tag avance.
FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694 AS deps
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
# `npm ci` seul : le repli `npm install` pouvait résoudre d'autres versions
# que celles du lockfile, sans que rien ne le signale.
RUN npm ci --omit=dev

# ── Stage 2 : image finale ──
FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694
# curl est REQUIS : extensions (NovelFull, NovelBin…) et proxy d'images
# l'utilisent pour contourner les empreintes TLS anti-bot (Cloudflare).
# Sert aussi au HEALTHCHECK.
RUN apk add --no-cache curl
ENV NODE_ENV=production \
    PORT=8080 \
    FRONTEND_DIR=/app/frontend
WORKDIR /app/server

# Dépendances déjà installées
COPY --from=deps /app/server/node_modules ./node_modules
# Code backend
COPY server/ ./
# Frontend statique (servi par Express en prod via FRONTEND_DIR)
# Toutes les pages via glob : plus de liste a maintenir quand une page
# apparait ou disparait (c'est ce qui cassait le build Docker du CI)
COPY *.html manifest.webmanifest service-worker.js /app/frontend/
COPY assets/ /app/frontend/assets/

# Dossiers inscriptibles + droits au user non-root « node ». `backups` est
# créé ICI, et non par l'app au premier dump : un volume Docker nommé reprend
# le propriétaire du dossier de l'image à sa création. Absent de l'image, il
# serait créé par root et la sauvegarde nocturne échouerait (docs/exploitation.md).
RUN mkdir -p uploads backups && chown -R node:node /app
USER node

# Version de l'image, posée par release.yml (`--build-arg VERSION=…`). En
# étiquette seulement : APP_VERSION, côté app, signifie « app de bureau ».
ARG VERSION=dev
LABEL org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.source="https://github.com/Abdoulrazack1/Inko" \
      org.opencontainers.image.licenses="Apache-2.0"

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS "http://127.0.0.1:${PORT}/api/health" || exit 1

# Crée le schéma de base au 1er démarrage (les erreurs sont visibles dans les
# logs, pas masquées) puis remplace le shell par node (signaux UNIX propagés).
CMD ["sh", "-c", "node db/init.js; exec node server.js"]
