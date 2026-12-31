#!/usr/bin/env bash
# Prepare the koryta-rejestr-umow VM: whether the register answers it at all,
# then packages, the koryta user, uv, the checkout and the units, and start the
# crawl. create-vm.sh runs it. Run it again, as root on the VM, after a change
# to the units:
#
#   gcloud compute ssh koryta-rejestr-umow --zone=europe-central2-b --project=koryta-pl \
#     --command='sudo bash -s' < data/rejestr_umow/setup-vm.sh
set -euo pipefail

repo_url=${REPO_URL:-https://github.com/SzymonPajzert/koryta.git}
unit=koryta-rejestr-umow
user=koryta
repo=/home/$user/koryta

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q --no-install-recommends ca-certificates curl git unattended-upgrades

echo "== Does the register answer this machine?"
# Asked as the crawler asks (jobs/rejestr_umow/client.py).
answer=$(curl -sS --max-time 60 -A "KorytaCrawler/0.1 (+http://koryta.pl/crawler)" --json '{}' \
  "https://rejestrumow.gov.pl/api-dp/v1/agreements/search?offset=0&limit=1" 2>&1) || true
if [[ $answer != *'"totalMatchingElements"'* ]]; then
  echo "!! No: ${answer:0:300}" >&2
  echo "Nothing was started. If a second try in ten minutes ends the same way, the" >&2
  echo "register does not let this network in: delete the VM (see create-vm.sh)." >&2
  exit 1
fi
echo "Yes."

# Always on, so it restarts by itself for the updates that need it, between the
# run that is over by 02:50 and the next one at 03:05.
timedatectl set-timezone Europe/Warsaw
cat >/etc/apt/apt.conf.d/60koryta <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "02:55";
EOF

mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=500M\n' >/etc/systemd/journald.conf.d/koryta.conf
systemctl restart systemd-journald

if [[ ! -e /swapfile ]]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  echo '/swapfile none swap sw 0 0' >>/etc/fstab
  swapon /swapfile
fi

id -u "$user" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$user"
as_user() { sudo -u "$user" -H bash -c "$1"; }
as_user '[[ -x ~/.local/bin/uv ]] || curl -LsSf https://astral.sh/uv/install.sh | sh'
as_user "[[ -d $repo/.git ]] || git clone --quiet --depth 1 --branch '${KORYTA_BRANCH:-main}' $repo_url $repo"

# On a rerun a crawl is probably going, and there is one at a time.
systemctl stop "$unit.service" 2>/dev/null || true

echo "== The code, its environment, and what is left to read"
as_user "$repo/data/rejestr_umow/run.sh --dry-run"

for file in "$unit.service" "$unit.timer"; do
  install -m 0644 "$repo/data/rejestr_umow/$file" "/etc/systemd/system/$file"
done
systemctl daemon-reload
systemctl enable --now "$unit.timer"
systemctl start --no-block "$unit.service"
systemctl list-timers "$unit.timer" --no-pager
echo "Done, and the first run is going: https://koryta.pl/admin/procesy, or here journalctl -fu $unit"
