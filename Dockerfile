# HRD LMS Kit, self-hosted image (Node.js and SQLite)
#   docker build -t hrd-lms-kit .
#   docker run -d -p 8080:8080 -v hrd-data:/data -e SETUP_TOKEN=change-me hrd-lms-kit
# Or use docker-compose.yml, or the installer in install/.

# Build once on the build machine's platform; the output is plain JavaScript for every architecture
FROM --platform=$BUILDPLATFORM node:24-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
COPY public ./public
RUN npm run build:node

FROM node:24-alpine
LABEL org.opencontainers.image.title="HRD LMS Kit" \
      org.opencontainers.image.description="Training administration LMS for Korean government-funded vocational courses" \
      org.opencontainers.image.source="https://github.com/BudongJW/hrd-lms-kit" \
      org.opencontainers.image.licenses="MIT"
ENV NODE_ENV=production \
    DB_PATH=/data/hrd-lms.sqlite \
    BACKUP_DIR=/data/backups \
    PUBLIC_DIR=/app/public \
    PORT=8080 \
    HOST=0.0.0.0
WORKDIR /app
COPY --from=build /src/dist/server.mjs ./server.mjs
COPY --from=build /src/public ./public
RUN rm -f ./public/_headers && mkdir -p /data/backups && chown -R node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "server.mjs"]
