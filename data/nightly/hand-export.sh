#!/usr/bin/env bash
# A Firestore export of the named collections alone, for a run by hand that
# needs them as they are now rather than as the 02:00 export had them. Run as
# the project owner, from any machine with gcloud:
#
#   bash data/nightly/hand-export.sh nodes edges notes
#
# Firestore bills one read per document exported: nodes were about 40k and
# edges about 153k on 2026-11-19, against 608,019 documents for the whole
# site. Never force scheduledFirestoreExport for this (Cloud Scheduler's
# "Force run" on firebase-schedule-scheduledFirestoreExport-europe-west1): it
# exports every collection.
#
# It writes gs://koryta-pl-crawled/hand-exports/date=<UTC>/, never under the
# site's hostname=koryta.pl/: every reader there takes the newest folder for a
# whole export. A run reads it only when told to, with
# KORYTA_EXPORT_PREFIX=hand-exports (stores.config.HAND_EXPORT_PREFIX); see
# data/nightly/README.md.
set -euo pipefail

if (($# == 0)); then
  echo "usage: $0 COLLECTION... (e.g. nodes edges notes)" >&2
  exit 2
fi
for collection in "$@"; do
  if [[ ! "$collection" =~ ^[A-Za-z][A-Za-z0-9_]*$ ]]; then
    echo "Not a collection id: $collection" >&2
    exit 2
  fi
done
ids=$(IFS=,; echo "$*")

# Stamped as the site's exports are, so the same readers parse it. Seconds
# alone: BSD date has no %N.
stamp=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)
target="gs://koryta-pl-crawled/hand-exports/date=$stamp"

echo "Exporting $ids to $target/"
gcloud firestore export "$target" \
  --project=koryta-pl --database=koryta-pl --collection-ids="$ids"

cat <<EOF

Done: $target/

A night by hand reads it with --setenv=KORYTA_EXPORT_PREFIX=hand-exports on the
systemd-run line, and --only the steps that read nothing else (the export,
companies, people and company_updates read nodes, edges and notes); see
data/nightly/README.md. Remove it once the run is over:

  gcloud storage rm -r $target/
EOF
