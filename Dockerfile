# atlas — SvelteKit (adapter-node) container image.
# Self-contained: builds against the committed data/ snapshot (no `pnpm sync`,
# no workspace/Ollama/Forgejo needed — integrations degrade gracefully at runtime).
FROM node:22-bookworm-slim
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
EXPOSE 3000
CMD ["node", "build"]
