# syntax=docker/dockerfile:1

# The base image is pinned by its multi-platform digest; the tag is for people.
# Change both together: docker buildx imagetools inspect node:<tag>
ARG NODE_IMAGE=node:24.12.0-bookworm-slim@sha256:7326fb2dbdce998edd72140946851be64ef4a643e8715e138ca467e8e9d92c99

# ---- manifests: enough for npm, so changing code does not reinstall packages
FROM ${NODE_IMAGE} AS manifests
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

# ---- build: compiles the core, the web app and the server
FROM manifests AS build
RUN npm ci
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
RUN npm run build

# ---- packages: only what the server needs while it runs
FROM manifests AS packages
RUN npm ci --omit=dev --workspace=@benchledger/core --workspace=@benchledger/server

# ---- the image itself
FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    BENCHLEDGER_HOST=0.0.0.0 \
    BENCHLEDGER_PORT=8792 \
    BENCHLEDGER_DATA_DIR=/var/lib/benchledger
WORKDIR /app
RUN groupadd --system --gid 10001 benchledger \
  && useradd --system --uid 10001 --gid benchledger --home-dir /nonexistent benchledger \
  && install -d -o benchledger -g benchledger -m 0700 /var/lib/benchledger \
  && printf '#!/bin/sh\nexec node /app/apps/server/dist/cli.js "$@"\n' > /usr/local/bin/benchledger \
  && chmod 0755 /usr/local/bin/benchledger
COPY --from=packages /app ./
COPY --from=build /app/packages/core/dist packages/core/dist
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/web/dist apps/web/dist
COPY skills skills
COPY deploy/healthcheck.mjs deploy/
COPY LICENSE ./
USER benchledger
VOLUME /var/lib/benchledger
EXPOSE 8792
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["node", "deploy/healthcheck.mjs"]
CMD ["node", "apps/server/dist/cli.js", "serve"]
