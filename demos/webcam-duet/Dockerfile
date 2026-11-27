FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/src/server ./src/server
COPY --from=build /app/src/shared/protocol.ts ./src/shared/protocol.ts
COPY --from=build /app/src/control/normalize.ts ./src/control/normalize.ts
USER node
EXPOSE 8080
CMD ["node", "src/server/main.ts", "--production"]
