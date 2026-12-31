#!/usr/bin/env bash
# koryta-rejestr-umow.service's ExecStart: brings the checkout and its
# environment up to date, then reads the register until the next run is near.
# Arguments go to koryta_rejestr_umow. By hand, while the service is stopped:
#
#   sudo -u koryta -H /home/koryta/koryta/data/rejestr_umow/run.sh --dry-run
set -euo pipefail

export PATH="$HOME/.local/bin:$PATH"
cd "$(dirname "$0")/../.."

# In a function, which bash reads whole: the checkout replaces this file.
run() {
  # main, once it has the crawler; until then the branch the VM was set up from.
  # GitHub being down costs no run: the code fetched last is still here.
  for branch in main "$(git branch --show-current)"; do
    if git fetch --quiet --depth 1 origin "$branch" &&
      git cat-file -e FETCH_HEAD:data/rejestr_umow/run.sh 2>/dev/null; then
      git checkout --quiet --force -B "$branch" FETCH_HEAD
      break
    fi
  done
  KORYTA_VERSION=$(git rev-parse HEAD)
  export KORYTA_VERSION
  echo "Code: $(git branch --show-current), $(git log -1 --format='%h %s')"

  cd data/pipelines
  # Without uv's cache, which would keep every version it ever installed.
  uv sync --frozen --no-default-groups --no-cache --quiet
  exec .venv/bin/koryta_rejestr_umow --max-minutes 345 "$@"
}
run "$@"
