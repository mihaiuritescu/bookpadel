# Development image, shared by the API and the web app. Source code is mounted
# by docker-compose.yml; rebuild only when dependencies change.
FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir -p /data/uploads /data/private && chown -R node:node /app /data
USER node
COPY --chown=node:node package.json package-lock.json tsconfig.base.json ./
COPY --chown=node:node apps/api/package.json apps/api/
COPY --chown=node:node apps/web/package.json apps/web/
COPY --chown=node:node packages/shared/package.json packages/shared/
RUN npm ci --no-audit --no-fund
COPY --chown=node:node apps apps
COPY --chown=node:node packages packages
