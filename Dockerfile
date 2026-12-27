FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server server
COPY web web
USER node
CMD ["node","server/index.js"]
