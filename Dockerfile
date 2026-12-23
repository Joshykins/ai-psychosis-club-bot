FROM node:22-alpine
WORKDIR /app
RUN apk add --no-cache su-exec && npm install -g pnpm@10.14.0
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile
COPY --chown=node:node *.js reroll.png ./
ENV NODE_ENV=production DATA_DIR=/data/reroll
# Railway mounts volumes as root. Grant access only to our subdirectory.
CMD ["sh", "-c", "mkdir -p /data/reroll && chown node:node /data/reroll && exec su-exec node node index.js"]
