#!/bin/bash
# The golden replay end to end on the fixtures' frozen clock, as CI runs it
# (.github/workflows/vitest.yml, job `golden`): Postgres in Docker, the seed
# (scale 0.1) and the production build on this host, both under libfaketime,
# the Auth emulator (no Java) on the real clock. Linux with Docker, Node 24
# and libfaketime (apt: libfaketime). From the repo root, after `npm ci` and
# `npm run build` in frontend/.
#
#   bash frontend/scripts/golden/replay-frozen.sh [--record]
#
# GOLDEN_WORK (a directory for the logs; a new temporary one by default),
# GOLDEN_PG_PORT (55499), GOLDEN_APP_PORT (3000), GOLDEN_HOST_FAKETIME (the
# host's libfaketime.so.1) and GOLDEN_PG_DOCKER_ARGS (more `docker run`
# arguments for Postgres, e.g. --cpus 2) change the defaults.
set -euo pipefail
ROOT=$(pwd)
FE=$ROOT/frontend
[ -f "$FE/.output/server/index.mjs" ] || { echo "no build: run npm run build in frontend/" >&2; exit 1; }
WORK=${GOLDEN_WORK:-$(mktemp -d)}
mkdir -p "$WORK"
HOST_LIB=${GOLDEN_HOST_FAKETIME:-/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1}
PG_PORT=${GOLDEN_PG_PORT:-55499}
APP_PORT=${GOLDEN_APP_PORT:-3000}
PG=koryta-golden-pg

eval "$(bash "$FE/scripts/golden/frozen-clock.sh" "$WORK/faketime")"
[ -f "$HOST_LIB" ] || { echo "no $HOST_LIB: apt-get install libfaketime" >&2; exit 1; }
echo "golden: clock offset ${GOLDEN_FAKETIME} s, logs in $WORK"

pids=()
cleanup() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  docker rm -f "$PG" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# The host's processes on the frozen clock.
frozen() {
  LD_PRELOAD=$HOST_LIB FAKETIME=$GOLDEN_FAKETIME FAKETIME_DONT_FAKE_MONOTONIC=1 "$@"
}

# Postgres as its own user from the start: libfaketime's per-process
# semaphore, made by root, would not open after the entrypoint drops to it.
docker rm -f "$PG" >/dev/null 2>&1 || true
# shellcheck disable=SC2086
docker run -d --name "$PG" --user postgres -p "127.0.0.1:$PG_PORT:5432" ${GOLDEN_PG_DOCKER_ARGS:-} \
  -v "$GOLDEN_FAKETIME_DIR:/faketime:ro" -e LD_PRELOAD=/faketime/libfaketime.so.1 \
  -e FAKETIME="$GOLDEN_FAKETIME" -e FAKETIME_DONT_FAKE_MONOTONIC=1 \
  -e POSTGRES_PASSWORD=golden postgres:17.7-bookworm -c fsync=off >/dev/null
for i in $(seq 60); do
  docker exec "$PG" pg_isready -U postgres -h 127.0.0.1 -q 2>/dev/null && break
  [ "$i" = 60 ] && { docker logs "$PG" | tail -5; exit 1; }
  sleep 1
done
docker exec "$PG" psql -U postgres -h 127.0.0.1 -qc "CREATE DATABASE golden"
echo "golden: Postgres says $(docker exec "$PG" psql -U postgres -h 127.0.0.1 -Atc 'SELECT now()')"
DB=postgres://postgres:golden@127.0.0.1:$PG_PORT/golden

(cd "$FE" && DATABASE_URL=$DB SEED_MODE=seed SEED_SCALE=0.1 frozen npx tsx scripts/pg/demo-init.ts) \
  > "$WORK/seed.log" 2>&1 || { tail -20 "$WORK/seed.log"; exit 1; }

AUTH_EMULATOR_DIR=$ROOT PATH=$FE/node_modules/.bin:$PATH \
  sh "$ROOT/docker/app/auth-emulator.sh" > "$WORK/auth.log" 2>&1 &
pids+=($!)
for i in $(seq 120); do
  grep -q "auth-emulator: ready" "$WORK/auth.log" && break
  [ "$i" = 120 ] && { tail -20 "$WORK/auth.log"; exit 1; }
  sleep 1
done

(cd "$FE" && DATABASE_URL=$DB NODE_ENV=production HOST=127.0.0.1 PORT=$APP_PORT \
  FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
  NUXT_PUBLIC_VUEFIRE_CONFIG_PROJECT_ID=demo-koryta-pl GOOGLE_CLOUD_PROJECT=demo-koryta-pl \
  KORYTA_NOINDEX=true NUXT_SITE_INDEXABLE=false SENTRY_ENABLED=false MAIL_WORKER=false \
  frozen node .output/server/index.mjs) > "$WORK/app.log" 2>&1 &
pids+=($!)
for i in $(seq 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$APP_PORT/api/me" || true)
  case $code in 2*|4*) break ;; esac
  [ "$i" = 120 ] && { tail -20 "$WORK/app.log"; exit 1; }
  sleep 1
done
echo "golden: app says $(curl -sI "http://127.0.0.1:$APP_PORT/api/stats/database" | grep -i '^date:')"

cd "$FE"
GOLDEN_URL=http://127.0.0.1:$APP_PORT GOLDEN_AUTH_URL=http://127.0.0.1:9099 \
  npx tsx scripts/golden/run.ts "$@" | tee "$WORK/golden.log"
exit "${PIPESTATUS[0]}"
