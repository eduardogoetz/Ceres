FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci

FROM deps AS fonte
COPY . .

FROM fonte AS teste
CMD ["sh", "-c", "npm run typecheck && npm test && npm run test:integracao"]

FROM fonte AS compilado
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine AS api
WORKDIR /app
ENV NODE_ENV=production MIGRATIONS_DIR=/app/db/migrations
COPY --from=compilado /app/package.json ./
COPY --from=compilado /app/node_modules node_modules
COPY --from=compilado /app/apps/api/package.json apps/api/
COPY --from=compilado /app/apps/api/dist apps/api/dist
COPY db db
USER node
CMD ["node", "apps/api/dist/api.js"]

FROM nginx:alpine AS web
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=compilado /app/apps/web/dist /usr/share/nginx/html
