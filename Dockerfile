FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
COPY client/package.json ./client/package.json
COPY server/package.json ./server/package.json
RUN npm ci

COPY client ./client
COPY server ./server
RUN npm run build

ENV NODE_ENV=production
ENV DATA_DIR=/var/data
ENV DB_PATH=/var/data/perfect-enterprises.db
ENV PORT=10000

EXPOSE 10000

CMD ["sh", "-c", "npm run seed:demo --workspace=server && npm start"]
