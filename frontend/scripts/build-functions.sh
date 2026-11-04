#!/bin/bash

# The functions emulator loads the compiled lib/. Without it no trigger runs,
# it says so once among its startup lines, and a page added while the app is
# running never gets its search index.

set -euo pipefail

cd "$(dirname "$0")/../functions"

if [ ! -d node_modules ]; then
    echo "Error: frontend/functions has no node_modules, so its triggers cannot be built." >&2
    echo "Run 'npm ci --prefix functions' first." >&2
    exit 1
fi

npm run build
