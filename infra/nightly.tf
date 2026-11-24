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

# --- Grants on the buckets ---

resource "google_storage_bucket_iam_member" "nightly_crawled_viewer" {
  bucket = "koryta-pl-crawled"
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.nightly.email}"
}

resource "google_storage_bucket_iam_member" "nightly_crawled_creator" {
  bucket = "koryta-pl-crawled"
  role   = "roles/storage.objectCreator"
  member = "serviceAccount:${google_service_account.nightly.email}"
}

resource "google_storage_bucket_iam_member" "nightly_compressed_viewer" {
  bucket = "koryta-pl-compressed"
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.nightly.email}"
}

resource "google_storage_bucket_iam_member" "nightly_compressed_creator" {
  bucket = "koryta-pl-compressed"
  role   = "roles/storage.objectCreator"
  member = "serviceAccount:${google_service_account.nightly.email}"
}

resource "google_storage_bucket_iam_member" "nightly_sharedcache_viewer" {
  bucket = "koryta-pl-sharedcache"
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.nightly.email}"
}

resource "google_storage_bucket_iam_member" "nightly_sharedcache_creator" {
  bucket = "koryta-pl-sharedcache"
  role   = "roles/storage.objectCreator"
  member = "serviceAccount:${google_service_account.nightly.email}"
}

# --- Grants on the secrets ---

resource "google_secret_manager_secret_iam_member" "nightly_pesel_salt" {
  secret_id = google_secret_manager_secret.pesel_salt.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.nightly.email}"
}

resource "google_secret_manager_secret_iam_member" "nightly_firebase_web_api_key" {
  secret_id = google_secret_manager_secret.firebase_web_api_key.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.nightly.email}"
}

resource "google_secret_manager_secret_iam_member" "nightly_rejestr_io_key" {
  secret_id = google_secret_manager_secret.rejestr_io_key.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.nightly.email}"
}
