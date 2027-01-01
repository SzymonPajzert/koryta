# infra

Terraform for the `koryta-pl` Google Cloud project. It describes what already
exists and changes nothing; status and phases are in
[#1288](https://github.com/SzymonPajzert/koryta/issues/1288).

## Layout

One root module and one state, no submodules. Files are named after what the
resource is for:

| File | Holds | Code it serves |
|---|---|---|
| `nightly.tf` | the nightly service account, all of its grants, the VM and its schedule | `data/nightly` |
| `extractor.tf` | the capture extractor, its queue, registry and service account | `data/pipelines/src/service` |
| `ci.tf` | `koryta-pipelines`, the account GitHub Actions work as, and its grants | `.github/workflows` |
| `dev.tf` | `dev-workflow`, the account of the dev box, and its grants | |
| `project.tf`, `storage.tf`, `secrets.tf`, `firestore.tf`, `wif.tf` | resources shared by several components, one file per Google Cloud service | |
| `imports.tf` | one-off `import` blocks for resources that already exist; deleted after the first apply | |

Two rules decide where something goes:
- A resource lives in the file of its owner, or in a per-service file when it
  has no single owner (buckets, databases, secret containers).
- A grant lives in the file of the account that receives it, so `nightly.tf`
  answers what the nightly account can do.

## Conventions

- Explicit resources, no `for_each` or `locals` to start with. Every resource
  is imported 1:1, so a plain address per resource keeps imports and review easy.
- Comments are section headings only. The reasoning goes into the commit
  message, with the `terraform plan` result.
- Resources that already exist are imported by `import` blocks with literal
  ids, kept together in `imports.tf` so the other files stay clean.

## Working with it

```sh
cd infra
terraform init
terraform fmt -recursive && terraform validate
terraform plan        # it must show only imports
```

`plan` takes a lock, an object in the state bucket, so it needs
`roles/storage.objectAdmin` there. With a viewer role alone, run
`terraform plan -lock=false`.

`terraform apply` and anything else that changes the project needs the rights
to change what it touches, IAM policies included, and to write to the state
bucket; today the project owner has them. State lives in the GCS bucket named
in `versions.tf`.
Secret values and people's e-mail addresses never go in this directory, the
repo is public.

## Extending

Start plain and change shape only when the plain version hurts:
- `for_each` when a dozen or more resources share one shape (the buckets, once
  they are resources). Not for a handful.
- A module when something is used a second time. Not before.
- Split a file when it passes a few hundred lines, by component.
- A refactor moves resources with `moved` blocks; nothing is destroyed and
  recreated.
- A new component is a new file named after it, plus a row in the table above.
