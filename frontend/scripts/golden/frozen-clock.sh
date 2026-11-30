#!/bin/bash
# Puts the golden stack on the clock its fixtures were recorded at
# (GOLDEN_NOW in tests/golden/clock.ts), with libfaketime: fetches the
# library for Debian bookworm (the postgres:17 and node:24 images) into DIR
# once, and prints the clock's offset and the library's directory. The
# offset is taken now, so every container started after this shares one
# clock. Nothing is preloaded on the host itself.
#
#   eval "$(frontend/scripts/golden/frozen-clock.sh /srv/faketime)"
#   docker compose -f compose.coolify.yaml -f docker/golden/compose.frozen-clock.yaml \
#     --profile emulator-auth up
#
# or, with docker run, on Postgres, the seed and the app:
#   -v "$GOLDEN_FAKETIME_DIR:/faketime:ro" -e LD_PRELOAD=/faketime/libfaketime.so.1
#   -e FAKETIME="$GOLDEN_FAKETIME" -e FAKETIME_DONT_FAKE_MONOTONIC=1
# and Postgres started as its own user (--user postgres, as compose.coolify.yaml
# does): libfaketime keeps a semaphore per process, and one that root made
# before the entrypoint dropped to postgres cannot be opened. The Auth
# emulator keeps the real clock: its tokens are only checked for expiry.
set -euo pipefail
DIR=${1:?usage: frozen-clock.sh <dir for libfaketime>}
HERE=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$DIR"
if [ ! -f "$DIR/libfaketime.so.1" ]; then
  docker run --rm -v "$DIR:/out" debian:bookworm-slim sh -c \
    'apt-get update -qq >/dev/null && apt-get install -y -qq libfaketime >/dev/null &&
     cp "$(dpkg -L libfaketime | grep "/libfaketime.so.1$")" /out/' >&2
fi
NOW=$(sed -n 's/^export const GOLDEN_NOW = "\(.*\)";$/\1/p' "$HERE/../../tests/golden/clock.ts")
if AT=$(date -u -d "$NOW" +%s 2>/dev/null); then :; else
  AT=$(date -j -u -f "%Y-%m-%dT%H:%M:%S" "${NOW%.*}" +%s) # BSD date
fi
OFFSET=$((AT - $(date +%s)))
echo "export GOLDEN_FAKETIME_DIR='$(cd "$DIR" && pwd)'"
# A signed offset in seconds: the clock runs on from GOLDEN_NOW.
echo "export GOLDEN_FAKETIME='${OFFSET}'"
