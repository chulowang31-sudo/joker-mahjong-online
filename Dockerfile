FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=7860
COPY --chown=1000:1000 package.json ./
RUN npm install --omit=dev && chown -R 1000:1000 /app
COPY --from=builder --chown=1000:1000 /app/dist ./dist
COPY --from=builder --chown=1000:1000 /app/dist-server ./dist-server
USER 1000
EXPOSE 7860
CMD ["node", "dist-server/index.mjs"]
