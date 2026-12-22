FROM node:24-bookworm-slim

WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm exec next build

ENV NODE_ENV=production
ENV PORT=5000
ENV API_PORT=5000

EXPOSE 5000

CMD ["node", "server/index.mjs"]
