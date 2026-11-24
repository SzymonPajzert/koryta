# Nightly VM

# --- Service account ---

resource "google_service_account" "nightly" {
  account_id   = "koryta-nightly"
  display_name = "koryta nightly VM"
}

# --- Grants on the service account ---

resource "google_service_account_iam_member" "nightly_token_creator_self" {
  service_account_id = google_service_account.nightly.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:${google_service_account.nightly.email}"
}

# --- Grants on the project ---

resource "google_project_iam_member" "nightly_datastore_user" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.nightly.email}"

  condition {
    title      = "agent-tasks-only"
    expression = "resource.name==\"projects/koryta-pl/databases/agent-tasks\""
  }
}
