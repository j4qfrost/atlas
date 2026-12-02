# atlas — SvelteKit (adapter-node) container image.
# Self-contained: builds against the committed data/ snapshot (no `pnpm sync`,
# no workspace/Ollama/Forgejo needed — integrations degrade gracefully at runtime).
#
# Includes git + the d2 CLI so the unified deploy can run the diagram studio: signed-in editors
# work in a studio clone on a volume (see deploy/entrypoint.sh); everyone else is served the
# diagrams baked into this image (ATLAS_PUBLISHED_ROOT=/app). fonts-dejavu-core lets the OG cards
# (src/lib/server/og.ts) render; without a font they fall back to the static /og-default.png.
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
COPY . .
# Node 25+ no longer bundles corepack: install the pnpm that package.json's packageManager pins.
RUN npm install -g "$(node -p 'require("./package.json").packageManager')" \
  && pnpm install --frozen-lockfile && pnpm build
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
EXPOSE 3000
ENTRYPOINT ["/app/deploy/entrypoint.sh"]
CMD ["node", "build"]
