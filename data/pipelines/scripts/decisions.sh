#!/usr/bin/env bash
# What the decisions in a snapshot say about which window is worth fetching.
#
#   bash data/pipelines/scripts/decisions.sh snapshot-2026-11-20T03:00:09.046Z
#
# Reads only the audit log and the two declaration files already in the
# snapshot - no download, a couple of seconds. Prints how far back the decisions
# go, how many there are, on how many days, and what kinds of action they are.
set -euo pipefail

DIR="${1:-}"
if [[ -z "$DIR" ]]; then
  echo "usage: $0 SNAPSHOT_DIR (e.g. snapshot-2026-11-20T03:00:09.046Z)" >&2
  exit 2
fi

cd "$(dirname "$0")/.."

uv run python src/scripts/snapshot_decisions.py "$DIR"
