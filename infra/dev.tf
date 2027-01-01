# Dev workflow

# --- Service account ---

resource "google_service_account" "dev_workflow" {
  account_id   = "dev-workflow"
  display_name = "Dev workflow"
}

# --- Grants on the project ---

resource "google_project_iam_member" "dev_workflow_itds" {
  project = var.project_id
  role    = "projects/koryta-pl/roles/koryta_pl_itds"
  member  = "serviceAccount:${google_service_account.dev_workflow.email}"
}

resource "google_project_iam_member" "dev_workflow_bigquery_data_viewer" {
  project = var.project_id
  role    = "roles/bigquery.dataViewer"
  member  = "serviceAccount:${google_service_account.dev_workflow.email}"
}

resource "google_project_iam_member" "dev_workflow_bigquery_job_user" {
  project = var.project_id
  role    = "roles/bigquery.jobUser"
  member  = "serviceAccount:${google_service_account.dev_workflow.email}"
}

resource "google_project_iam_member" "dev_workflow_cloudfunctions_viewer" {
  project = var.project_id
  role    = "roles/cloudfunctions.viewer"
  member  = "serviceAccount:${google_service_account.dev_workflow.email}"
}

resource "google_project_iam_member" "dev_workflow_compute_viewer" {
  project = var.project_id
  role    = "roles/compute.viewer"
  member  = "serviceAccount:${google_service_account.dev_workflow.email}"
}

resource "google_project_iam_member" "dev_workflow_logging_viewer" {
  project = var.project_id
  role    = "roles/logging.viewer"
  member  = "serviceAccount:${google_service_account.dev_workflow.email}"
}

resource "google_project_iam_member" "dev_workflow_monitoring_viewer" {
  project = var.project_id
  role    = "roles/monitoring.viewer"
  member  = "serviceAccount:${google_service_account.dev_workflow.email}"
}

resource "google_project_iam_member" "dev_workflow_run_viewer" {
  project = var.project_id
  role    = "roles/run.viewer"
  member  = "serviceAccount:${google_service_account.dev_workflow.email}"
}
