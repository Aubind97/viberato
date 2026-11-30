# Self-hosted viberato: the app plus a tiny API that keeps a shared library in SQLite (/data).
FROM oven/bun:1.4.5 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN BASE_PATH= bun run build

FROM oven/bun:1.4.5-slim
WORKDIR /app
COPY --from=build /app/build ./build
COPY server/index.ts ./server/
COPY src/lib/core ./src/lib/core
RUN mkdir /data && chown bun:bun /data
USER bun
ENV DATA_DIR=/data PORT=3000
VOLUME /data
EXPOSE 3000
CMD ["bun", "server/index.ts"]
