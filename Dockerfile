FROM node:24-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY client/package*.json ./client/
RUN npm --prefix client ci

COPY client ./client
RUN npm --prefix client run build

COPY server ./server

ENV NODE_ENV=production
ENV PORT=4000
ENV DB_PATH=/app/data/ledger.db

EXPOSE 4000

CMD ["node", "server/index.js"]
