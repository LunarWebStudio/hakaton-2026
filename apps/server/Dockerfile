ARG BUN_VERSION=1.3.8
FROM oven/bun:${BUN_VERSION} AS bun
FROM node:24-bookworm-slim AS node
FROM ubuntu:24.04 AS base

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates openssl libengine-gost-openssl python3-venv libatomic1 \
 && rm -rf /var/lib/apt/lists/*
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY --from=node /usr/local/bin/node /usr/local/bin/node
RUN python3 -m venv /opt/cms-venv \
 && /opt/cms-venv/bin/pip install --no-cache-dir asn1crypto==1.5.1
COPY deploy/ubuntu/openssl-gost.cnf /etc/otpb-openssl.cnf
ENV CMS_PYTHON=/opt/cms-venv/bin/python \
    CMS_OPENSSL=/usr/bin/openssl \
    OPENSSL_CONF=/etc/otpb-openssl.cnf

FROM base AS pruner
WORKDIR /app
COPY . .
RUN bun x turbo prune server --docker

FROM base AS installer
WORKDIR /app
COPY --from=pruner /app/out/json ./
COPY --from=pruner /app/out/bun.lock ./bun.lock
COPY --from=pruner /app/out/full ./out/full
COPY packages /app/packages
COPY apps/server/src ./apps/server/src
COPY turbo.json ./turbo.json
RUN bun install

FROM base AS builder
WORKDIR /app
COPY --from=installer /app ./
RUN bun run --filter="@lunarweb/*" build

FROM base
WORKDIR /app
COPY --from=builder /app/apps/server ./apps/server
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
EXPOSE 3000
CMD ["sh", "-c", "bun run --cwd packages/database db:migrate && exec bun run --filter=server start"]
