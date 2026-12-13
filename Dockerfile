# FirstChartView / fxcharts — multi-stage build.
# Build:   docker build -t fxcharts .
# Runtime needs: FXCHARTS_PINE_PYTHON (bundled python3 with duckdb), FXCHARTS_BACKTEST_ROOT.
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT_STANDALONE=1
# PUBLIC build args (no secrets baked in)
ARG NEXT_PUBLIC_APP_URL=/
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
RUN npm run build

# Python engine stage: same slim python that runs pine/worker.py with duckdb.
FROM python:3.12-slim-bookworm AS pine
RUN pip install --no-cache-dir duckdb==1.5.1 numpy
COPY pine /app/pine

FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN useradd -m app
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./_next/static
COPY --from=builder /app/public ./public
COPY --from=pine /usr/local /usr/local/python-engine
COPY --from=pine /app/pine ./pine
# backtest data mounted at runtime: FXCHARTS_BACKTEST_ROOT=/data (read-only)
USER app
EXPOSE 3000
CMD ["node", "server.js"]
