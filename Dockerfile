# AIAC-NB administration platform
FROM node:22-slim

ENV NODE_ENV=production \
    PORT=3000 \
    AICNB_DB=/data/aicnb.db \
    AICNB_UPLOADS=/data/uploads \
    AICNB_BACKUPS=/data/backups

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY public ./public

# All records, receipts and backups live in /data (a Docker volume).
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--no-warnings", "server/index.js"]
