# syntax=docker/dockerfile:1
# Multi-arch (amd64/arm64) image: the oven/bun tag is a manifest list.

FROM docker.io/oven/bun:1.5.0 AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY domain/package.json domain/
COPY server/package.json server/
COPY web/package.json web/
RUN bun install --frozen-lockfile
COPY domain domain
COPY web web
RUN bun run --cwd web build

FROM docker.io/oven/bun:1.5.0 AS runtime
WORKDIR /app
# Forces config.ts to refuse DEV_USER, so a dev .env can never open an identity bypass.
ENV NODE_ENV=production \
    DATABASE_PATH=/data/tamia.db
COPY package.json bun.lock ./
COPY domain/package.json domain/
COPY server/package.json server/
COPY web/package.json web/
RUN bun install --frozen-lockfile --production
COPY domain domain
COPY server server
COPY --from=build /app/web/dist web/dist
# The build context keeps the host's file modes, and a clone checked out with a strict
# umask has owner-only files the `bun` user could not read: make the app world-readable.
# /data is the volume; the image's non-root user is `bun` (uid 1000).
RUN chmod -R a+rX /app && mkdir /data && chown bun:bun /data
USER bun
VOLUME /data
# The server binds 127.0.0.1, so run with host networking (see docker-compose.yml).
# /api needs an identity, so the check fetches the static index instead.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD bun -e "const r = await fetch('http://127.0.0.1:' + (process.env.PORT ?? 3200) + '/'); process.exit(r.ok ? 0 : 1)"
CMD ["bun", "server/src/index.ts"]
