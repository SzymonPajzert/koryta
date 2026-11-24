
This directory holds the Terraform for the `koryta-pl` Google Cloud project.
The tracking issue lists the phases and what is in scope.

1. Before finishing a run
   - `terraform fmt -recursive`, then `terraform validate`.
   - `terraform plan` must show no changes for anything imported: the code
     describes what exists, it does not change it.

1. Changing the project
   - Commands that change the project (`terraform apply`, `gcloud ... create`,
     `update`, `delete`, `add-iam-policy-binding`) are run by someone with
     owner rights, not from an agent session. Reading is fine: `plan`,
     `gcloud ... list`, `describe`, `get-iam-policy`.
   - Import what already exists, with an `import` block, before describing it.

1. What never goes into the repo
   - Secret values. Manage the secret container, never a `google_secret_manager_secret_version`.
   - State, `.tfvars` files and the state bucket's name. State stays in the GCS backend.
   - IAM bindings for people and their e-mail addresses; the repo is public.
     Service accounts and groups only.

1. What stays out of Terraform
   - Firestore rules and indexes, Cloud Functions and the Firebase extensions:
     the Firebase CLI deploys them.
   - App Hosting backends, Auth and App Check.
   - The inside of the nightly VM (`data/nightly/setup-vm.sh`).
