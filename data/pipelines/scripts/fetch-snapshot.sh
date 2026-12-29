#!/usr/bin/env bash
# Download one Firestore export of koryta.pl and report what it holds.
#
#   bash data/pipelines/scripts/fetch-snapshot.sh 2026-12-27T01:00:20.483Z
#
# Reads every collection the benchmark wants out of the one export named (so
# every file describes one moment in time), writes them as JSONL under
# snapshot-<day>/, then prints per collection the fields it carries and any the
# benchmark needs that are missing.
#
# Needs read access to gs://koryta-pl-crawled/ and application-default
# credentials (gcloud auth application-default login).
set -euo pipefail

STAMP="${1:-2026-12-27T01:00:20.483Z}"
DAY="${STAMP%%T*}"
OUT="${2:-snapshot-$DAY}"

cd "$(dirname "$0")/.."

if ! gcloud auth application-default print-access-token >/dev/null 2>&1; then
  echo "UWAGA: brak poświadczeń application-default." >&2
  echo "       Uruchom: gcloud auth application-default login" >&2
fi

echo "== Pobieram eksport $STAMP ==="
uv run python src/scripts/fetch_snapshot.py --stamp "$STAMP" --out "$OUT"

echo
echo "== Sprawdzam, co jest w środku =="
set +e
uv run python src/scripts/snapshot_fields.py "$OUT"
missing=$?
set -e

echo
if [[ $missing -eq 0 ]]; then
  echo "OK: wszystkie potrzebne pola są obecne."
else
  echo "Uwaga: czegoś brakuje (patrz BRAKUJE wyżej)."
fi
echo "Dane w $(pwd)/$OUT"
