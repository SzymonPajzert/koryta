#!/usr/bin/env bash
# Create the small VM that reads the register of public contracts
# (koryta_rejestr_umow), once, as the project owner: its service account and
# that account's grants, the VM, and through setup-vm.sh everything on it, the
# first run included. Each step checks first, so a rerun carries on.
#
#   bash data/rejestr_umow/create-vm.sh
#
# While main has no data/rejestr_umow, name the branch that has:
#   KORYTA_BRANCH=<branch> bash data/rejestr_umow/create-vm.sh
#
# To stop paying for it, with nothing lost but the machine:
#   gcloud compute instances delete koryta-rejestr-umow --zone=europe-central2-b --project=koryta-pl
#
# dev-workflow cannot run this: it gets 403 on IAM and Compute.
set -euo pipefail

project=${PROJECT:-koryta-pl}
zone=${ZONE:-europe-central2-b}
vm=${VM:-koryta-rejestr-umow}
# The register's pace is the limit, not the machine. 2 GB: a run held 0.8 GB
# with three million contracts to choose from (2026-12-31).
machine=${MACHINE:-e2-small}
disk_gb=${DISK_GB:-20}
sa_name=${SA_NAME:-koryta-rejestr-umow}
sa="$sa_name@$project.iam.gserviceaccount.com"
bucket=koryta-pl-sharedcache
branch=${KORYTA_BRANCH:-main}

g() { gcloud --project="$project" --quiet "$@"; }

if ! curl -fsSo /dev/null "https://raw.githubusercontent.com/SzymonPajzert/koryta/$branch/data/rejestr_umow/run.sh"; then
  echo "!! $branch has no crawler to run: name the branch that has, as above." >&2
  exit 1
fi

echo "== Service account $sa"
if ! g iam service-accounts describe "$sa" >/dev/null 2>&1; then
  g iam service-accounts create "$sa_name" --display-name="koryta contracts register VM"
  # A new account takes a few seconds to be grantable.
  sleep 15
fi

echo "== The job's log in gs://$bucket: read it and add to it, never replace or delete"
for role in objectViewer objectCreator; do
  g storage buckets add-iam-policy-binding "gs://$bucket" \
    --member="serviceAccount:$sa" --role="roles/storage.$role" >/dev/null
done

echo "== /admin/procesy: write job runs to the ops database"
# All of agent-tasks, the task list too: data/pipelines/src/jobs/README.md.
g projects add-iam-policy-binding "$project" --member="serviceAccount:$sa" \
  --role=roles/datastore.user \
  --condition="expression=resource.name==\"projects/$project/databases/agent-tasks\",title=agent-tasks-only" \
  >/dev/null

echo "== VM $vm"
if ! g compute instances describe "$vm" --zone="$zone" >/dev/null 2>&1; then
  g compute instances create "$vm" --zone="$zone" \
    --machine-type="$machine" --subnet=default \
    --service-account="$sa" --scopes=cloud-platform \
    --image-family=debian-13 --image-project=debian-cloud \
    --boot-disk-size="${disk_gb}GB" --boot-disk-type=pd-balanced \
    --shielded-secure-boot --shielded-vtpm --shielded-integrity-monitoring \
    --labels=purpose=koryta-rejestr-umow
fi

echo "== Set-up on the VM, once it takes SSH"
for _ in {1..12}; do
  g compute ssh "$vm" --zone="$zone" --command=true </dev/null >/dev/null 2>&1 && break
  sleep 10
done
g compute ssh "$vm" --zone="$zone" \
  --command="sudo env KORYTA_BRANCH=$branch bash -s" \
  <"$(dirname "$0")/setup-vm.sh"
