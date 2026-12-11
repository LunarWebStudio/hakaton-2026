FROM oven/bun:1.3.14 AS bun
FROM node:24-bookworm-slim AS node
FROM ubuntu:24.04 AS base
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl libengine-gost-openssl python3-venv libatomic1 \
 && rm -rf /var/lib/apt/lists/*
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY --from=node /usr/local/bin/node /usr/local/bin/node
RUN python3 -m venv /opt/cms-venv && /opt/cms-venv/bin/pip install --no-cache-dir asn1crypto==1.5.1
COPY deploy/ubuntu/openssl-gost.cnf /etc/otpb-openssl.cnf
ENV CMS_PYTHON=/opt/cms-venv/bin/python CMS_OPENSSL=/usr/bin/openssl OPENSSL_CONF=/etc/otpb-openssl.cnf
WORKDIR /app

FROM base AS build
COPY . .
RUN bun install --frozen-lockfile
ARG PUBLIC_URL=https://otpb.example.com
ENV DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build REDIS_URL=redis://127.0.0.1:6379 \
 S3_REGION=us-east-1 S3_ENDPOINT=http://127.0.0.1:9000 S3_ACCESS_KEY=unused S3_SECRET_KEY=unused \
 CORS_COOKIE_DOMAIN=otpb.example.com BETTER_AUTH_SECRET=build-placeholder-secret-not-used-at-runtime \
 MAIN_ADMIN_EMAIL=build@example.test MAIN_ADMIN_PASSWORD=build-placeholder-password \
 FRONTEND_URL=$PUBLIC_URL BACKEND_URL=$PUBLIC_URL VITE_SERVER_URL=$PUBLIC_URL \
 VITE_FRONTEND_URL=$PUBLIC_URL VITE_SERVER_URL_INTERNAL=http://api:3000
RUN bun run build:packages && bun run build

FROM base AS app
RUN useradd --system --uid 10001 --create-home otpb
COPY --from=build --chown=10001:10001 /app /app
USER otpb
EXPOSE 3000 3001
CMD ["sh", "-c", "bun run --cwd packages/database db:migrate && exec bun run --cwd apps/server start"]
