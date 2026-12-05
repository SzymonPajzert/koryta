
This directory holds the Terraform for the `koryta-pl` Google Cloud project.
The tracking issue lists the phases and what is in scope.

1. Layout and style (details in `README.md`)
   - One root module, files named after the component (`nightly.tf`) or, for
     shared resources, after the Google Cloud service (`storage.tf`). A grant
     goes in the file of the account that receives it.
   - Explicit resources; their `import` blocks go in `imports.tf`, removed
     after the first apply. No `for_each`, `locals` or
     modules until the README's "Extending" says the plain version hurts; a
     refactor uses `moved` blocks.
   - Comments are section headings only. The reasoning goes into the commit
     message, together with the `terraform plan` result.

1. Before finishing a run
   - `terraform fmt -recursive`, then `terraform validate`.
   - `terraform plan` must show no changes for anything imported: the code
     describes what exists, it does not change it.

1. Changing the project
   - Commands that change the project (`terraform apply`, `gcloud ... create`,
     `update`, `delete`, `add-iam-policy-binding`) are run by someone with
     owner rights, not from an agent session. Reading is fine: `plan`,
     `gcloud ... list`, `describe`, `get-iam-policy`.
   - Import what already exists, with an `import` block in `imports.tf`,
     before describing it.

1. What never goes into the repo
   - Secret values. Manage the secret container, never a `google_secret_manager_secret_version`.
   - State, `.tfvars` files and the state bucket's name. State stays in the GCS backend.
   - IAM bindings for people and their e-mail addresses; the repo is public.
     Service accounts and groups only.
   - Raw `terraform plan` output in an issue or PR. For the VM it lists the
     instance metadata, with people's SSH keys and e-mail addresses. Give the
     counts and the resources that change instead.

1. What stays out of Terraform
   - Firestore rules and indexes, Cloud Functions and the Firebase extensions:
     the Firebase CLI deploys them.
   - App Hosting backends, Auth and App Check.
   - The inside of the nightly VM (`data/nightly/setup-vm.sh`).
