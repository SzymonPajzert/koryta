#!/usr/bin/env bash
# List the site's Firestore export stamps, oldest first, each marked complete or
# not. A complete one has its `.overall_export_metadata`, which Firestore writes
# last - so an incomplete stamp is an export still running or one that aborted.
#
#   bash data/pipelines/scripts/list-exports.sh
#
# The `date=` namespace is a UTC timestamp, so the 02:00 Warsaw dump is the
# 01:00Z one in winter and 00:00Z in summer.
set -euo pipefail

cd "$(dirname "$0")/.."

uv run python src/scripts/fetch_snapshot.py --list
