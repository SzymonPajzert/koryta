#!/usr/bin/env bash
# Fetch only the small, decision-carrying collections of one export, and say
# what they hold.
#
#   bash data/pipelines/scripts/fetch-decisions.sh 2026-12-27T01:00:20.483Z
#
# The audit log holds every decision (who, when, on what) and the two
# declaration collections the BIP side. Together ~35k documents, so this is
# quick - it is what tells us how far back the decisions go before any of the
# big collections is fetched.
#
# Runs from wherever you are: it steps into data/pipelines itself, so it needs
# no path in front of the stamp.
set -euo pipefail

STAMP="${1:-2026-12-27T01:00:20.483Z}"
DAY="${STAMP%%T*}"
OUT="${2:-snapshot-$DAY}"

cd "$(dirname "$0")/.."

if ! gcloud auth application-default print-access-token >/dev/null 2>&1; then
  echo "UWAGA: brak poświadczeń application-default." >&2
  echo "       Uruchom: gcloud auth application-default login" >&2
fi

echo "== Pobieram decyzje z eksportu $STAMP =="
uv run python src/scripts/fetch_snapshot.py \
  --stamp "$STAMP" \
  --out "$OUT" \
  --collections audit declarationPublications declarationCandidacies

echo
echo "== Podsumowanie =="
uv run python src/scripts/snapshot_decisions.py "$OUT"
