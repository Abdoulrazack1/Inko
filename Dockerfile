# ============================================================
# Inko — image de production (multi-stage, node:22-alpine LTS)
# ============================================================
# Le contexte de build est la RACINE du dépôt : on a besoin du
# backend (server/) ET du frontend statique (*.html, assets/…).

# ── Stage 1 : dépendances backend (cache des node_modules) ──
# OPS-02 : image de base épinglée par empreinte. Une étiquette seule
# (« 22-alpine ») change sous nos pieds à chaque publication ; dependabot
# (écosystème docker) propose la nouvelle empreinte en pull request.
FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS deps
WORKDIR /app/server
COPY server/package.json server/package-lock.json server/.npmrc ./
RUN npm ci --omit=dev

# ── Stage 2 : front minifié (PER-01) ──
# esbuild vient du lockfile de la racine ; rien de ce stage ne reste dans
# l'image finale, hors le résultat.
FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY *.html manifest.webmanifest service-worker.js ./
COPY assets/ ./assets/
COPY LICENSE ./
COPY scripts-ci/build/build-web.js scripts-ci/build/gen-licences.js ./scripts-ci/build/
COPY scripts-ci/build/licences/ ./scripts-ci/build/licences/
RUN node scripts-ci/build/build-web.js --sortie /frontend

# ── Stage 3 : image finale ──
FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a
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
COPY --from=web /frontend/ /app/frontend/
# OPS-07 : les sources. `server/extensions/*/` est ignoré par git (ce sont les
# copies INSTALLÉES) : une image construite depuis un dépôt propre n'en avait
# donc aucune — zéro source, catalogue vide. Le chargeur installe au démarrage
# celles qui manquent depuis extensions-community/, à côté de server/.
COPY extensions-community/ /app/extensions-community/

# Dossiers inscriptibles (fichiers importés, sauvegardes, sources installées)
# + droits au user non-root « node ». uploads et backups sont des VOLUMES dans
# docker-compose.yml : sans eux, ils disparaissaient à chaque mise à jour.
RUN mkdir -p uploads backups extensions journaux && chown -R node:node /app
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
