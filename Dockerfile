FROM node:22-slim

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/ens-fleet/package.json packages/ens-fleet/package.json
COPY packages/hedera-agents/package.json packages/hedera-agents/package.json
COPY packages/bloxchain-guard/package.json packages/bloxchain-guard/package.json
COPY apps/web/package.json apps/web/package.json

RUN npm ci

COPY deployments ./deployments
COPY packages/shared ./packages/shared
COPY packages/ens-fleet ./packages/ens-fleet
COPY apps/web ./apps/web

RUN npm run build -w apps/web

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

WORKDIR /app/apps/web
EXPOSE 3000

CMD ["sh", "-c", "/app/node_modules/.bin/next start -H 0.0.0.0 -p ${PORT:-3000}"]
