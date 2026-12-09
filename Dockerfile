# chronos-hw-test-dashboard — Node HTTP lab service (Podman / Docker)
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787
ENV PUBLIC_BASE_URL=http://127.0.0.1:8787
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY docs ./docs
COPY scripts ./scripts
COPY fixtures ./fixtures
EXPOSE 8787
USER node
CMD ["node", "dist/server.js"]
