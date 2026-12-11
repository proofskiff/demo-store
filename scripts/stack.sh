#!/usr/bin/env bash
# ProofSkiff demo stack: Postgres -> Medusa backend -> fault proxy -> Next.js storefront.
# Everything runs as plain processes bound to 127.0.0.1. No Docker.
#
#   scripts/stack.sh up      # install/build if needed, start, seed, wait until healthy
#   scripts/stack.sh down    # stop everything (Postgres data in .pgdata/ is kept)
#   scripts/stack.sh status  # health of each service
#   scripts/stack.sh reset   # down + delete .pgdata/ and build outputs that embed the publishable key
#
# If DATABASE_URL is already set (e.g. a GitHub Actions postgres service
# container), the local Postgres is not started and that database is used.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UP="$ROOT/store/upstream"
BACKEND_DIR="$UP/apps/backend"
SF_DIR="$UP/apps/storefront"
RUN="$ROOT/.run"
mkdir -p "$RUN"

PG_PORT="${PG_PORT:-5432}"
BACKEND_PORT="${BACKEND_PORT:-9000}"
PROXY_PORT="${FAULT_PROXY_PORT:-9100}"
CONTROL_PORT="${FAULT_PROXY_CONTROL_PORT:-9101}"
SF_PORT="${STOREFRONT_PORT:-8000}"
HOST=127.0.0.1

for d in /usr/lib/postgresql/16/bin /usr/lib/postgresql/*/bin; do
  [ -x "$d/pg_ctl" ] && PATH="$d:$PATH" && break
done
export PATH

EXTERNAL_DB=0
if [ -n "${DATABASE_URL:-}" ]; then EXTERNAL_DB=1; fi
export DATABASE_URL="${DATABASE_URL:-postgres://postgres@127.0.0.1:$PG_PORT/medusa}"

# Throwaway demo secrets. This stack is disposable and bound to localhost.
export JWT_SECRET="${JWT_SECRET:-proofskiff-demo-jwt-secret}"
export COOKIE_SECRET="${COOKIE_SECRET:-proofskiff-demo-cookie-secret}"
export STORE_CORS="http://localhost:$SF_PORT,http://127.0.0.1:$SF_PORT"
export ADMIN_CORS="http://localhost:$BACKEND_PORT,http://127.0.0.1:$BACKEND_PORT"
export AUTH_CORS="$STORE_CORS,$ADMIN_CORS"
export MEDUSA_DISABLE_TELEMETRY=true NEXT_TELEMETRY_DISABLED=1 CI="${CI:-true}"
export ADMIN_EMAIL="${ADMIN_EMAIL:-admin@example.test}"
export ADMIN_PASSWORD="${ADMIN_PASSWORD:-demo-admin-password}"

log() { printf '[stack %s] %s\n' "$(date +%H:%M:%S)" "$*"; }

wait_for() { # name url timeout_s
  local name=$1 url=$2 t=${3:-120} i
  for ((i = 0; i < t; i++)); do
    if curl -sf -o /dev/null "$url"; then log "$name healthy (${i}s)"; return 0; fi
    sleep 1
  done
  log "$name NOT healthy after ${t}s ($url)"; return 1
}

start_bg() { # name dir cmd...   (own session so `down` can kill the whole tree)
  local name=$1 dir=$2; shift 2
  (cd "$dir" && exec setsid "$@") >"$RUN/$name.log" 2>&1 </dev/null &
  echo $! >"$RUN/$name.pid"
}

stop_bg() {
  local name=$1 pid
  [ -f "$RUN/$name.pid" ] || return 0
  pid=$(cat "$RUN/$name.pid")
  if kill -0 "$pid" 2>/dev/null; then
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
    kill -KILL -- "-$pid" 2>/dev/null || true
    log "stopped $name"
  fi
  rm -f "$RUN/$name.pid"
}

elapsed() { awk -v a="$1" -v b="$(date +%s.%N)" 'BEGIN{printf "%.1f", b-a}'; }

running() { [ -f "$RUN/$1.pid" ] && kill -0 "$(cat "$RUN/$1.pid")" 2>/dev/null; }

rss_mb() { # sum RSS of a session (MB)
  local pid=$1
  ps -o rss= -s "$pid" 2>/dev/null | awk '{s+=$1} END {printf "%d", s/1024}'
}

pg_up() {
  if [ "$EXTERNAL_DB" = 1 ]; then log "using external DATABASE_URL"; return; fi
  if [ ! -d "$ROOT/.pgdata" ]; then
    log "initdb .pgdata/"
    initdb -D "$ROOT/.pgdata" -U postgres --auth=trust -E UTF8 >"$RUN/initdb.log"
  fi
  if ! pg_ctl -D "$ROOT/.pgdata" status >/dev/null 2>&1; then
    pg_ctl -D "$ROOT/.pgdata" -l "$RUN/postgres.log" -w \
      -o "-p $PG_PORT -k /tmp -c listen_addresses=$HOST" start >/dev/null
  fi
  psql -h $HOST -p "$PG_PORT" -U postgres -tAc "select 1 from pg_database where datname='medusa'" | grep -q 1 ||
    psql -h $HOST -p "$PG_PORT" -U postgres -qc "create database medusa"
  log "postgres up on $HOST:$PG_PORT"
}

cmd_up() {
  local t0; t0=$(date +%s.%N)
  pg_up

  if [ ! -d "$UP/node_modules" ]; then
    log "pnpm install (frozen lockfile)"
    (cd "$UP" && pnpm install --frozen-lockfile >"$RUN/install.log" 2>&1)
  fi
  local medusa="$BACKEND_DIR/node_modules/.bin/medusa"

  log "medusa db:migrate"
  (cd "$BACKEND_DIR" && "$medusa" db:migrate >"$RUN/migrate.log" 2>&1)
  (cd "$BACKEND_DIR" && "$medusa" user -e "$ADMIN_EMAIL" -p "$ADMIN_PASSWORD" >"$RUN/admin-user.log" 2>&1) ||
    grep -qi "already exists" "$RUN/admin-user.log" || { cat "$RUN/admin-user.log"; exit 1; }

  if [ ! -f "$BACKEND_DIR/.medusa/server/medusa-config.js" ]; then
    log "medusa build"
    (cd "$BACKEND_DIR" && "$medusa" build >"$RUN/medusa-build.log" 2>&1)
  fi

  local tb; tb=$(date +%s.%N)
  if ! running backend; then
    NODE_ENV="${BACKEND_NODE_ENV:-production}" start_bg backend "$BACKEND_DIR/.medusa/server" \
      "$medusa" start --host $HOST --port "$BACKEND_PORT"
  fi
  wait_for backend "http://$HOST:$BACKEND_PORT/health" 180
  local backend_ready; backend_ready=$(elapsed $tb)

  log "seed"
  MEDUSA_BACKEND_URL="http://$HOST:$BACKEND_PORT" SEED_OUT="$RUN/seed.json" node "$ROOT/scripts/seed.mjs" | tee "$RUN/seed.log"
  local pk; pk=$(node -p "require('$RUN/seed.json').publishableKey")

  if ! running proxy; then
    FAULT_PROXY_UPSTREAM="http://$HOST:$BACKEND_PORT" FAULT_PROXY_PORT=$PROXY_PORT \
      FAULT_PROXY_CONTROL_PORT=$CONTROL_PORT start_bg proxy "$ROOT" node fault-proxy/server.mjs
  fi
  wait_for fault-proxy "http://$HOST:$CONTROL_PORT/health" 30

  # The storefront talks to the backend THROUGH the fault proxy.
  export NEXT_PUBLIC_MEDUSA_BACKEND_URL="http://$HOST:$PROXY_PORT"
  export NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY="$pk"
  export NEXT_PUBLIC_DEFAULT_REGION=us
  export NEXT_PUBLIC_BASE_URL="http://localhost:$SF_PORT"
  local stamp="$pk|$NEXT_PUBLIC_MEDUSA_BACKEND_URL"
  if [ ! -f "$SF_DIR/.next/BUILD_ID" ] || [ "$(cat "$RUN/storefront-build.stamp" 2>/dev/null)" != "$stamp" ]; then
    log "next build (publishable key is inlined at build time)"
    (cd "$SF_DIR" && ./node_modules/.bin/next build >"$RUN/storefront-build.log" 2>&1)
    echo "$stamp" >"$RUN/storefront-build.stamp"
  fi
  local ts; ts=$(date +%s.%N)
  if ! running storefront; then
    NODE_ENV=production start_bg storefront "$SF_DIR" ./node_modules/.bin/next start -H $HOST -p "$SF_PORT"
  fi
  wait_for storefront "http://$HOST:$SF_PORT/us" 120
  # warm the pages the tests use (first render compiles nothing in prod, but fills caches)
  for p in /us /us/store "/us/search?q=notebook" /us/products/proofskiff-field-notebook /us/account /us/cart; do
    curl -s -o /dev/null "http://$HOST:$SF_PORT$p" || true
  done
  local sf_ready; sf_ready=$(elapsed $ts)
  local total; total=$(elapsed $t0)

  local pg_mb=0
  if [ "$EXTERNAL_DB" = 0 ]; then pg_mb=$(ps -o rss= -C postgres | awk '{s+=$1} END {printf "%d", s/1024}'); fi
  local be_mb px_mb sf_mb
  be_mb=$(rss_mb "$(cat "$RUN/backend.pid")"); px_mb=$(rss_mb "$(cat "$RUN/proxy.pid")"); sf_mb=$(rss_mb "$(cat "$RUN/storefront.pid")")
  cat >"$RUN/boot.json" <<EOF
{
  "measured_at": "$(date -u +%FT%TZ)",
  "total_up_seconds": $(printf '%.1f' "$total"),
  "backend_start_to_healthy_seconds": $(printf '%.1f' "$backend_ready"),
  "storefront_start_to_healthy_seconds": $(printf '%.1f' "$sf_ready"),
  "rss_mb": { "postgres": $pg_mb, "medusa_backend": $be_mb, "fault_proxy": $px_mb, "storefront": $sf_mb,
              "total": $((pg_mb + be_mb + px_mb + sf_mb)) },
  "redis": "not started: Medusa falls back to in-memory event bus/cache/locking, sufficient for a single-process demo"
}
EOF
  log "stack up in $(printf '%.1f' "$total")s; memory: pg=${pg_mb}MB backend=${be_mb}MB proxy=${px_mb}MB storefront=${sf_mb}MB"
  log "storefront http://localhost:$SF_PORT/us  backend http://$HOST:$BACKEND_PORT  proxy http://$HOST:$PROXY_PORT  control http://$HOST:$CONTROL_PORT"
}

cmd_down() {
  stop_bg storefront; stop_bg proxy; stop_bg backend
  if [ "$EXTERNAL_DB" = 0 ] && [ -d "$ROOT/.pgdata" ] && pg_ctl -D "$ROOT/.pgdata" status >/dev/null 2>&1; then
    pg_ctl -D "$ROOT/.pgdata" -m fast -w stop >/dev/null && log "stopped postgres"
  fi
}

cmd_status() {
  local rc=0
  check() { if curl -sf -o /dev/null "$2"; then echo "  $1: up ($2)"; else echo "  $1: DOWN ($2)"; rc=1; fi; }
  if [ "$EXTERNAL_DB" = 0 ]; then
    if pg_ctl -D "$ROOT/.pgdata" status >/dev/null 2>&1; then echo "  postgres: up ($HOST:$PG_PORT)"; else echo "  postgres: DOWN"; rc=1; fi
  else echo "  postgres: external ($DATABASE_URL)"; fi
  check backend "http://$HOST:$BACKEND_PORT/health"
  check fault-proxy "http://$HOST:$CONTROL_PORT/health"
  check storefront "http://$HOST:$SF_PORT/us"
  return $rc
}

case "${1:-}" in
  up) cmd_up ;;
  down) cmd_down ;;
  status) cmd_status ;;
  reset) cmd_down; rm -rf "$ROOT/.pgdata" "$RUN/storefront-build.stamp" "$RUN/seed.json"; log "reset done" ;;
  *) echo "usage: $0 up|down|status|reset" >&2; exit 2 ;;
esac
