#!/usr/bin/env bash
# Add the collections a snapshot is missing, from the same export it came from.
#
#   bash data/pipelines/scripts/add-collections.sh snapshot-2026-11-20T03:00:09.046Z
#
# The first snapshots kept only the person-side collections (nodes, edges,
# votes, extractions, notes). The decision and its channel are elsewhere: who
# decided and whether it was published or withheld is in `audit`, the approvals
# in `revisions`, and the BIP side in the `declaration*` collections. Without
# them a benchmark can describe a person but not why the page was published or
# rejected.
#
# Re-reads the same export, so the added files describe the same moment as the
# ones already there. Files already present are left untouched: only the named
# collections are written.
#
# Needs read access to gs://koryta-pl-crawled/ and application-default
# credentials (gcloud auth application-default login).
set -euo pipefail

DIR="${1:-}"
if [[ -z "$DIR" ]]; then
  echo "usage: $0 SNAPSHOT_DIR (e.g. snapshot-2026-11-20T03:00:09.046Z)" >&2
  exit 2
fi

# snapshot-<stamp>, with or without a directory in front of it.
STAMP="${DIR%/}"
STAMP="${STAMP##*snapshot-}"
if [[ "$STAMP" == "$DIR" ]]; then
  echo "Nie widzę znacznika w nazwie katalogu: $DIR" >&2
  echo "Oczekuję katalogu nazwanego snapshot-<stamp>." >&2
  exit 2
fi

MISSING=(
  audit
  revisions
  declarationCandidacies
  declarationExtracts
  declarationPublications
  declarationAnswers
  declarationLinks
)

cd "$(dirname "$0")/.."

if ! gcloud auth application-default print-access-token >/dev/null 2>&1; then
  echo "UWAGA: brak poświadczeń application-default." >&2
  echo "       Uruchom: gcloud auth application-default login" >&2
fi

echo "== Dodaję brakujące zbiory z eksportu $STAMP =="
uv run python src/scripts/fetch_snapshot.py \
  --stamp "$STAMP" \
  --out "$DIR" \
  --collections "${MISSING[@]}"

echo
echo "== Sprawdzam, co jest w środku =="
set +e
uv run python src/scripts/snapshot_fields.py "$DIR"
