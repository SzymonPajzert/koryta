#!/usr/bin/env bash
# koryta-nightly.service's ExecStart (koryta-nightly.timer starts it at 02:15,
# a quarter of an hour after the 02:00 Firestore export).
# Checks that it is night, brings the checkout and its environment up to date,
# and hands over to koryta_nightly (data/pipelines/src/jobs/nightly), which
# runs the night's steps.
#
#   night.sh                    the scheduled run: only inside the night
#                               window, and the VM powers off when it is over
#   night.sh --force [--stay-up] [ARGS...]
#                               a run by hand, at any time; ARGS go to
#                               koryta_nightly, e.g. --only people, or
#                               --dry-run
#
# By hand, the way the service runs it - a service of its own, which a dropped
# SSH connection does not end (`--pty` would: koryta_nightly handles only
# SIGTERM, and a hangup kills it):
#   sudo systemd-run --unit=koryta-nightly-manual --uid=koryta --gid=koryta \
#     --property=EnvironmentFile=/etc/koryta/nightly.env \
#     --property=StateDirectory=koryta-nightly \
#     --property='ExecStopPost=+/home/koryta/koryta/data/nightly/idle.sh now' \
#     /home/koryta/koryta/data/nightly/night.sh --force
#   journalctl -u koryta-nightly-manual -f
#
# The ExecStopPost powers the VM off when the run is over, and after --stay-up
# leaves it to koryta-idle.timer (idle.sh).
set -euo pipefail

# bash reads a script while it runs it, and the checkout below can rewrite
# this very file under it. Run from a copy.
if [[ "${KORYTA_BOOT_COPY:-}" != 1 ]]; then
  copy=$(mktemp /tmp/koryta-nightly-boot.XXXXXX)
  cp "$0" "$copy"
  KORYTA_BOOT_COPY=1 exec bash "$copy" "$@"
fi

force=0
stay_up=0
if [[ "${1:-}" == "--force" ]]; then
  force=1
  shift
  if [[ "${1:-}" == "--stay-up" ]]; then
    stay_up=1
    shift
  fi
fi

repo=${KORYTA_REPO:-/home/koryta/koryta}
ref=${KORYTA_REF:-origin/main}
state=${STATE_DIRECTORY:-/var/lib/koryta-nightly}
# The night is Warsaw's, and so are the pipelines' naive dates.
export TZ=Europe/Warsaw
export PATH="$HOME/.local/bin:/usr/local/go/bin:$PATH"

# 01:00-06:00 by default. The timer catches up on a missed 02:15 at the next
# boot, so a start outside the window is somebody booting the VM to look at
# it: run nothing, and leave it to idle.sh.
in_night_window() {
  local now=$((10#$1)) from=$((10#${KORYTA_NIGHT_FROM:-0100})) until=$((10#${KORYTA_NIGHT_UNTIL:-0600}))
  if ((from <= until)); then
    ((now >= from && now < until))
  else
    ((now >= from || now < until))
  fi
}

now=$(date +%H%M)
if ((force == 0)); then
  if ! in_night_window "$now"; then
    echo "Started at $now (Warsaw), outside the night window: running nothing, staying up."
    exit 0
  fi
  # From here on poweroff.sh switches the VM off when the unit stops, however
  # this script ends - a failed update included.
  touch "$state/poweroff-requested"
elif ((stay_up)); then
  # For idle.sh, the run's ExecStopPost.
  touch "$state/stay-up-once"
else
  rm -f "$state/stay-up-once"
fi

# Shared with the requests worker (koryta-requests.service), which holds it for
# each run somebody asked for on the site: a night started meanwhile waits for
# that run - minutes - rather than losing the night to it. A second night does
# not get it in that time either, and gives up.
exec 9>"$state/lock"
if ! flock --nonblock 9; then
  echo "$state/lock is held - a run asked for on the site, or another night; waiting"
  if ! flock --wait "${KORYTA_LOCK_WAIT:-1800}" 9; then
    echo "Still held after ${KORYTA_LOCK_WAIT:-1800} s; not starting."
    # A night leaves the VM up for the run that holds it; idle.sh switches it
    # off. A run by hand leaves what that run asked for.
    ((force)) || rm -f "$state/poweroff-requested"
    exit 1
  fi
fi

echo "$(date -Is) koryta nightly on $(hostname), code $ref"

deadline=()
if ((force)); then
  export KORYTA_JOB_TRIGGER=manual
else
  export KORYTA_JOB_TRIGGER=schedule
  # Nothing new starts after this, so the night is over before the instance
  # schedule's 07:00 stop; a hand run has no deadline.
  deadline=(--stop-by "${KORYTA_NIGHT_STOP_BY:-06:30}")
fi

# koryta_nightly reports its own run. Until it takes over, a night that stops
# puts a failed one on /admin/procesy from here: the step it stopped at and what
# that said (data/pipelines/src/jobs/nightly/start.py), sent from whatever
# environment the last night left. That takes a minute at most, and whether it
# worked or not the script then ends, which is what poweroff.sh waits for.
doing=""
said=$(mktemp)
not_started() {
  cat "$said" || true
  echo "The night stops at $doing, exit code $1."
  timeout --kill-after=10 60 "$repo/data/pipelines/.venv/bin/python" \
    "$repo/data/pipelines/src/jobs/nightly/start.py" "$doing" "$1" <"$said" ||
    echo "It could not be put on /admin/procesy."
}
trap 'not_started $?' EXIT
trap 'exit 143' TERM

step() {
  doing=$1
  shift
  "$@" >"$said" 2>&1
  cat "$said"
}

# The code. --force: this checkout is the VM's alone, nothing edits it by hand.
step "git fetch" git -C "$repo" fetch --quiet --prune origin
step "git checkout" git -C "$repo" checkout --quiet --force --detach "$ref"
version=$(git -C "$repo" rev-parse HEAD)
export KORYTA_VERSION="$version"
echo "Code: $version $(git -C "$repo" log -1 --format=%s)"

# Its environment: the pipelines' base dependencies plus pytest for the
# invariants (not the ml group, 4.5 GB of torch nothing here needs), and the
# compressor built from the same checkout.
step "uv sync" env -C "$repo/data/pipelines" \
  uv sync --frozen --no-default-groups --group test
mkdir -p "$state/bin"
step "go build" env -C "$repo/data/compressor" \
  go build -o "$state/bin/compressor" ./cmd/compressor

# Secrets from Secret Manager into this process's environment only, never onto
# the disk: the PESEL key KrsOdpisSeats fingerprints with, and the web key the
# people import exchanges its custom token with (public, but kept with the
# other). The secrets are the ones the people import's Cloud Run runbook
# creates (data/pipelines/src/jobs/CLOUD_RUN.md). The rejestr.io key is not
# read here: the paid step reads it itself, for its own process alone
# (data/pipelines/src/jobs/nightly).
secret() {
  gcloud secrets versions access latest --secret="$1" --quiet 2>/dev/null
}
if [[ -z "${KORYTA_PESEL_SALT:-}" && -n "${KORYTA_PESEL_SECRET:-}" ]]; then
  if KORYTA_PESEL_SALT=$(secret "$KORYTA_PESEL_SECRET"); then
    export KORYTA_PESEL_SALT
  else
    echo "Could not read the PESEL key ($KORYTA_PESEL_SECRET): the steps that need it will be skipped."
  fi
fi
if [[ -z "${FIREBASE_WEB_API_KEY:-}" && -n "${KORYTA_WEB_KEY_SECRET:-}" ]]; then
  if FIREBASE_WEB_API_KEY=$(secret "$KORYTA_WEB_KEY_SECRET"); then
    export FIREBASE_WEB_API_KEY
  else
    echo "Could not read the web key ($KORYTA_WEB_KEY_SECRET): the people import will be skipped."
  fi
fi

export KORYTA_COMPRESSOR="$state/bin/compressor"
export KORYTA_NIGHTLY_LOGS="$state/logs"

cd "$repo/data/pipelines"
# KORYTA_NIGHTLY_ARGS is split into words on purpose: it is a list of flags.
# shellcheck disable=SC2206
night=(.venv/bin/koryta_nightly "${deadline[@]}" ${KORYTA_NIGHTLY_ARGS:-} "$@")
# The plan first: a module that does not import, or a flag it does not know,
# stops the night here, while not_started can still say so.
step "koryta_nightly" "${night[@]}" --dry-run
exec "${night[@]}"
