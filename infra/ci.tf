# GitHub Actions

# --- Service account ---

resource "google_service_account" "pipelines" {
  account_id   = "koryta-pipelines"
  display_name = "koryta nightly pipelines (read-only)"
}

# --- Grants on the service account ---

resource "google_service_account_iam_member" "pipelines_github_workload_identity" {
  service_account_id = google_service_account.pipelines.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.repository/SzymonPajzert/koryta"
}

# --- Grants on the buckets ---

resource "google_storage_bucket_iam_member" "pipelines_crawled_viewer" {
  bucket = google_storage_bucket.crawled.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.pipelines.email}"
}
