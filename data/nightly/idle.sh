#!/bin/sh
# Power the VM off when nothing needs it. Run as root:
#
#   idle.sh       once nothing has for half an hour: koryta-idle.service, which
#                 koryta-idle.timer starts every five minutes
#   idle.sh now   at once: the ExecStopPost of a run by hand (night.sh), unless
#                 the run was started with --stay-up
#
# busy() says what needs it; /etc/koryta/stay-up keeps it up whatever else
# does. The switching off is poweroff.sh's, which leaves it to the requests
# worker when a run asked for on the site is waiting.
set -u

STATE=${STATE_DIRECTORY:-/var/lib/koryta-nightly}
STAY_UP=${KORYTA_STAY_UP:-/etc/koryta/stay-up}
# Its time is when the VM was last seen busy; gone at every boot.
LAST_BUSY=${KORYTA_LAST_BUSY:-/run/koryta-last-busy}
IDLE_MINUTES=30

# Whether somebody is logged in. `who` misses a session with no terminal, as
# `gcloud compute ssh --command` opens.
logged_in() {
  [ -z "$(who)" ] || return 0
  for session in $(loginctl list-sessions --no-legend | awk '{ print $1 }'); do
    case $(loginctl show-session "$session" --property=Class --value) in
      user*) return 0 ;;
    esac
  done
  return 1
}

# Whether somebody holds the lock $1. A missing one is not made: the night
# could not open root's.
held() {
  [ -e "$1" ] && ! flock -n "$1" true
}

# The nights going now, the scheduled one and those by hand. A oneshot service
# is "activating" while it runs; a run by hand that calls this as it ends is
# "deactivating".
nights() {
  systemctl list-units --plain --no-legend --state=activating,active \
    'koryta-nightly*.service'
}

# What needs the VM, or nothing.
busy() {
  now=$(TZ=Europe/Warsaw date +%H%M)
  if [ -e "$STAY_UP" ]; then
    echo "$STAY_UP exists"
  elif [ "$now" -ge 0145 ] && [ "$now" -lt 0630 ]; then
    echo "the night switches the VM off"
  elif [ -n "$(nights)" ] || held "$STATE/lock" || held "$STATE/requests.busy"; then
    echo "a run is going"
  elif logged_in; then
    echo "somebody is logged in"
  fi
}

reason=$(busy)
if [ "${1:-}" = now ]; then
  if [ -e "$STATE/stay-up-once" ]; then
    rm -f "$STATE/stay-up-once"
    reason="asked with --stay-up"
  fi
  if [ -n "$reason" ]; then
    echo "idle.sh: $reason, staying up"
    exit 0
  fi
else
  if [ -n "$reason" ] || [ ! -e "$LAST_BUSY" ]; then
    touch "$LAST_BUSY"
    exit 0
  fi
  idle=$((($(date +%s) - $(stat -c %Y "$LAST_BUSY")) / 60))
  [ "$idle" -ge "$IDLE_MINUTES" ] || exit 0
  echo "idle.sh: nothing has needed the VM for $idle min"
fi
touch "$STATE/poweroff-requested"
exec "$(dirname "$0")/poweroff.sh" idle
