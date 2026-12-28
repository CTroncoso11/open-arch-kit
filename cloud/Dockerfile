# Build from the repository root: docker build -t open-arch-kit-cloud -f cloud/Dockerfile .
FROM node:24-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY web/package.json web/package-lock.json web/
RUN npm --prefix web ci
COPY src src
COPY assets assets
COPY docs docs
COPY LICENSE.md THIRD_PARTY.md ./
COPY web web
RUN npm --prefix web run build

FROM node:24-slim AS deps
WORKDIR /app
COPY cloud/package.json cloud/package-lock.json ./
RUN npm ci --omit=dev

# The server runs on Bun. cloud/package.json has the tests for it: npm run test:bun
FROM oven/bun:1.5.0-slim
RUN mkdir -p /data && chown bun:bun /data
WORKDIR /app
ENV NODE_ENV=production OAK_DATA_DIR=/data
# One node_modules for cloud/src and the shared src: only the packages of cloud/package.json.
COPY --from=deps /app/node_modules node_modules
# The engine keeps one version, the one of the root lockfile. In cloud/package.json, npm would put a second copy beside the one that src loads.
COPY --from=web /app/node_modules/oak-format/package.json /app/node_modules/oak-format/LICENSE /app/node_modules/oak-format/NOTICE node_modules/oak-format/
COPY --from=web /app/node_modules/oak-format/lib/src node_modules/oak-format/lib/src
# The apps of the internet get pictures and the guide: the style sheet of the engine, the fonts and the two documents.
COPY --from=web /app/node_modules/oak-format/lib/assets node_modules/oak-format/lib/assets
COPY docs/DSL.md docs/GUIDE.md docs/
COPY cloud/assets cloud/assets
COPY package.json ./
COPY src src
COPY cloud/src cloud/src
COPY cloud/packages/*.oakpack cloud/packages/
COPY cloud/package.json cloud/tsconfig.json cloud/
COPY --from=web /app/dist/web dist/web
ENV OAK_MODE=cloud HOST=0.0.0.0 PORT=4900
EXPOSE 4900
WORKDIR /app/cloud
USER bun
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD ["bun", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4900)+'/api/cloud/config').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["bun", "src/main.ts"]
