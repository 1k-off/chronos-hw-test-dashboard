# chronos-hw-test-dashboard — Node HTTP lab service (Podman / Docker)
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY .github/hardware-validation ./.github/hardware-validation
COPY lab ./lab
COPY mock_validation ./mock_validation
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787
ENV PUBLIC_BASE_URL=http://127.0.0.1:8787
ENV LAB_DB_PATH=/data/lab.sqlite
ENV HARDWARE_VALIDATION_DIR=/app/.github/hardware-validation
ENV MANUAL_QA_PATH=/app/lab/manual-qa.json
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY docs ./docs
COPY scripts ./scripts
COPY fixtures ./fixtures
COPY lab ./lab
COPY mock_validation ./mock_validation
COPY .github/hardware-validation ./.github/hardware-validation
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]
EXPOSE 8787
USER node
CMD ["node", "dist/server.js"]
