FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY backend.mjs ./
COPY company/auth.mjs company/config.mjs company/storage.mjs company/server.mjs company/content.mjs company/import-legacy.mjs ./company/
COPY web ./web
COPY drizzle ./drizzle
RUN mkdir -p /app/data /app/content && chown node:node /app/data /app/content
USER node
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 QA_DB_PATH=/app/data/qa.sqlite QA_CONTENT_DIR=/app/content
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node","company/server.mjs"]
