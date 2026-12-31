#!/usr/bin/env bash
# This workspace's site, built, on a local copy of the live pages.
#
#   npm run preview:prod-data          start it, or put a new build in its place
#   npm run preview:prod-data -- stop
#
# Returns once the site answers, and prints how to reach it from another machine.
# It is a build because `nuxt dev` serves some 1,200 modules one by one, which
# never finished loading over `ssh -L`.
#
# Emulators only, under demo-koryta-pl, so nothing here reaches production. What
# is changed on the site stays through every new build, until the stop.
set -euo pipefail
cd "$(dirname "$0")/.."
frontend=$PWD
self=$frontend/scripts/preview-prod-data.sh
state=$frontend/.firebase/preview

export USE_EMULATORS=true FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
# The lock of a stack that was stopped stays behind, and stops the next build.
export NUXT_IGNORE_LOCK=1
# With credentials the server asks the real project for tokens, a minute a page.
unset GOOGLE_APPLICATION_CREDENTIALS

running() {
  [ -f "$state/pid" ] && ps -o args= -p "$(cat "$state/pid")" | grep -qF "$self"
}

# Where a port of the stack is on this machine, which devns writes in the log.
relayed() {
  sed -n "s/^devns: guest :$1 -> host //p" "$state/stack.log" | grep . ||
    echo "127.0.0.1:$1"
}

# Whether every package is the one in the lockfile. A new workspace gets those of
# the main checkout, which can be older.
packages_match() {
  node -e '
    const read = (file) => {
      try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; }
    };
    for (const [path, locked] of Object.entries(read("package-lock.json").packages))
      if (path && !locked.optional && read(path + "/package.json").version !== locked.version)
        process.exit(1);
  '
}

# Runs a step into a log of its own, and shows the end of it if the step fails.
logged() {
  local log=$state/$1.log
  shift
  "$@" > "$log" 2>&1 || { tail -30 "$log" >&2; exit 1; }
}

# npm ci empties node_modules, so never while the emulators start from it. Once
# up, they do without.
install_packages() {
  if ! packages_match; then
    echo "Installing the packages in package-lock.json."
    logged npm-ci npm ci
  fi
}

build() {
  install_packages
  echo "Building, a minute or two. Logs: $state"
  logged build npx nuxt build
  rm -rf "$state/copy" "$state/next"
  cp -a .output "$state/copy"
  mv "$state/copy" "$state/next"
}

# The emulators and the site, which is started again whenever there is a next one.
serve() {
  export HOST=127.0.0.1 PORT=3000 JAVA_TOOL_OPTIONS=-Xmx4g
  npx firebase emulators:start --project demo-koryta-pl --only auth,firestore &
  npx wait-on --timeout 120s tcp:127.0.0.1:8080 tcp:127.0.0.1:9099
  npx tsx scripts/seed-emulator.ts --empty
  ../data/pipelines/.venv/bin/python -m scripts.live_pages "$1"

  local server=
  # Until its workspace is removed: nothing could stop it after that, and it
  # would keep its devns slot.
  while sleep 1 && [ -d "$frontend" ]; do
    if [ -d "$state/next" ]; then
      [ -z "$server" ] || { kill -9 "$server" && wait "$server" || true; }
      rm -rf "$state/site"
      mv "$state/next" "$state/site"
      (cd "$state/site" && exec node --env-file="$frontend/scripts/preview.env" server/index.mjs) &
      server=$!
    fi
    [ -z "$server" ] || kill -0 "$server"
  done
}

start() {
  # The newest copy the morning job keeps, or what `npm run db:pull` left.
  local export_dir
  export_dir=$(ls -d ~/.cache/koryta/firestore-export/date=* 2>/dev/null | tail -1) || true
  export_dir=${export_dir:-$frontend/.firebase/firestore_export}
  if [ ! -d "$export_dir/all_namespaces" ]; then
    echo "No Firestore export here: run 'npm run db:pull' first." >&2
    exit 1
  fi

  rm -rf "$state"
  mkdir -p "$state"
  install_packages
  echo "Loading the live pages of $(basename "$export_dir")."
  # Every stack binds the same ports. devns, where it is installed, gives each a
  # network of its own and relays these three to free ports of the machine.
  DEVNS_EXPOSE="3000 9099 8080" setsid nohup $(command -v devns) \
    bash "$self" serve "$export_dir" > "$state/stack.log" 2>&1 < /dev/null &
  echo $! > "$state/pid"
}

case "${1:-}" in
  "")
    running || start
    build
    tail -1 "$state/stack.log" | grep "slots are busy" || true
    until [ ! -e "$state/next" ] && curl -sfo /dev/null "http://$(relayed 3000)/o-nas"; do
      running || { tail -30 "$state/stack.log" >&2; exit 1; }
      sleep 1
    done
    # The home page counts the whole database when first opened, some 20 s.
    curl -s "http://$(relayed 3000)/" > /dev/null 2>&1 < /dev/null &
    echo "Up at http://$(relayed 3000). From another machine:"
    echo "  ssh -N -L 3000:$(relayed 3000) -L 9099:$(relayed 9099) -L 8080:$(relayed 8080) $(hostname)"
    echo "  http://localhost:3000, as szymon@koryta.local or admin@koryta.pl, password123"
    ;;
  serve) serve "$2" ;;
  stop)
    if running; then
      kill -- "-$(cat "$state/pid")"
      while running; do sleep 0.2; done
    fi
    rm -rf "$state"
    ;;
  *)
    sed -n '2,13s/^# \{0,1\}//p' "$self" >&2
    exit 2
    ;;
esac
