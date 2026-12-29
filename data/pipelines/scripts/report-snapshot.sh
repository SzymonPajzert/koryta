#!/usr/bin/env bash
# Report what a fetched snapshot holds, without downloading anything again.
#
#   bash data/pipelines/scripts/report-snapshot.sh snapshot-2026-12-27
#
# Per collection: the document count, every top-level field with how many
# documents carry it, and the fields the benchmark needs that are missing.
# Exits non-zero when something is missing.
set -euo pipefail

DIR="${1:-}"
if [[ -z "$DIR" ]]; then
  echo "usage: $0 SNAPSHOT_DIR (e.g. snapshot-2026-12-27)" >&2
  exit 2
fi

cd "$(dirname "$0")/.."

uv run python src/scripts/snapshot_fields.py "$DIR"
