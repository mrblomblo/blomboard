# Stage 1: Install dependencies and build all workspaces
FROM node:24-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/widget-sdk/package.json packages/widget-sdk/
COPY backend/package.json backend/
COPY frontend/package.json frontend/

RUN npm ci

COPY packages ./packages
COPY backend ./backend
COPY frontend ./frontend

RUN npm run build && npm prune --omit=dev

# Stage 2: Minimal production runtime
FROM node:24-alpine AS runtime

LABEL org.opencontainers.image.source="https://github.com/mrblomblo/blomboard" \
      org.opencontainers.image.description="Self-hosted browser startpage and modular Bento Grid widget dashboard."

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=7850 \
    DATA_DIR=/app/data

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/widget-sdk/package.json ./packages/widget-sdk/package.json
COPY --from=builder /app/packages/widget-sdk/dist ./packages/widget-sdk/dist
COPY --from=builder /app/backend/package.json ./backend/package.json
COPY --from=builder /app/backend/dist ./backend/dist
COPY --from=builder /app/frontend/dist ./frontend/dist
COPY examples/widgets ./examples/widgets

RUN rm -rf /app/examples/widgets/zips && \
    mkdir -p /app/data && \
    chown -R node:node /app/data

USER node

EXPOSE 7850

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 7850) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "backend/dist/index.js"]
