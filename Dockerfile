# atlas — SvelteKit (adapter-node) container image.
# Self-contained: builds against the committed data/ snapshot (no `pnpm sync`,
# no workspace/Ollama/Forgejo needed — integrations degrade gracefully at runtime).
#
# Includes git + the d2 CLI so the unified deploy can run the diagram studio: signed-in editors
# work in a studio clone on a volume (see deploy/entrypoint.sh); everyone else is served the
# diagrams baked into this image (ATLAS_PUBLISHED_ROOT=/app). fonts-dejavu-core lets the OG cards
# (src/lib/server/og.ts) render; without a font they fall back to the static /og-default.png.
#
# Two stages: the build stage has every dependency; the runtime stage gets only the server bundle,
# production dependencies and the files the server reads from disk. A new file read at runtime
# must be added to the COPY list below.
FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY . .
# Node 25+ no longer bundles corepack: install the pnpm that package.json's packageManager pins.
# --ignore-scripts on prune: `prepare` runs svelte-kit, which prune has just removed.
RUN npm install -g "$(node -p 'require("./package.json").packageManager')" \
  && pnpm install --frozen-lockfile && pnpm build \
  && CI=true pnpm prune --prod --ignore-scripts

FROM node:26-bookworm-slim
ARG D2_VERSION=0.7.1
ARG D2_SHA256=eb172adf59f38d1e5a70ab177591356754ffaf9bebb84e0ca8b767dfb421dad7
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates curl fonts-dejavu-core \
  && curl -fsSL -o /tmp/d2.tgz "https://github.com/terrastruct/d2/releases/download/v${D2_VERSION}/d2-v${D2_VERSION}-linux-amd64.tar.gz" \
  && echo "${D2_SHA256}  /tmp/d2.tgz" | sha256sum -c - \
  && tar -xzf /tmp/d2.tgz -C /tmp \
  && install -m 0755 "/tmp/d2-v${D2_VERSION}/bin/d2" /usr/local/bin/d2 \
  && rm -rf /tmp/d2.tgz "/tmp/d2-v${D2_VERSION}" \
  && apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
# read at runtime through ATLAS_PUBLISHED_ROOT (diagrams, search vectors, playground checksums)
COPY --from=build /app/data ./data
COPY --from=build /app/diagrams ./diagrams
COPY --from=build /app/vendor/d2js/SHA256SUMS ./vendor/d2js/SHA256SUMS
COPY --from=build /app/deploy/entrypoint.sh ./deploy/entrypoint.sh
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
EXPOSE 3000
ENTRYPOINT ["/app/deploy/entrypoint.sh"]
CMD ["node", "build"]
