# Capture extractor

# --- Service account ---

resource "google_service_account" "extractor" {
  account_id = "capture-extractor"
}

# --- Grants on the service account ---

resource "google_service_account_iam_member" "extractor_token_creator_self" {
  service_account_id = google_service_account.extractor.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:${google_service_account.extractor.email}"
}

resource "google_service_account_iam_member" "site_acts_as_extractor" {
  service_account_id = google_service_account.extractor.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:firebase-app-hosting-compute@koryta-pl.iam.gserviceaccount.com"
}

# --- Grants on the project ---

resource "google_project_iam_member" "extractor_datastore_user" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.extractor.email}"
}

resource "google_project_iam_member" "site_enqueues_extractions" {
  project = var.project_id
  role    = "roles/cloudtasks.enqueuer"
  member  = "serviceAccount:firebase-app-hosting-compute@koryta-pl.iam.gserviceaccount.com"
}

# --- Grants on the buckets ---

resource "google_storage_bucket_iam_member" "extractor_crawled_viewer" {
  bucket = google_storage_bucket.crawled.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.extractor.email}"
}

resource "google_storage_bucket_iam_member" "extractor_sharedcache_viewer" {
  bucket = google_storage_bucket.sharedcache.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.extractor.email}"
}

resource "google_storage_bucket_iam_member" "site_crawled_creator" {
  bucket = google_storage_bucket.crawled.name
  role   = "roles/storage.objectCreator"
  member = "serviceAccount:firebase-app-hosting-compute@koryta-pl.iam.gserviceaccount.com"
}

# --- Grants on the secrets ---

resource "google_secret_manager_secret_iam_member" "extractor_openrouter_api_key" {
  secret_id = google_secret_manager_secret.openrouter_api_key.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.extractor.email}"
}

# --- Grants on the service ---

resource "google_cloud_run_v2_service_iam_member" "extractor_invokes_itself" {
  name     = google_cloud_run_v2_service.extractor.name
  location = google_cloud_run_v2_service.extractor.location
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.extractor.email}"
}

# --- Queue and registry ---

resource "google_cloud_tasks_queue" "article_extraction" {
  name     = "article-extraction"
  location = var.region
}

resource "google_artifact_registry_repository" "koryta" {
  repository_id = "koryta"
  location      = var.region
  format        = "DOCKER"
}

# --- Service ---

resource "google_cloud_run_v2_service" "extractor" {
  name     = "capture-extractor"
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"

  scaling {
    max_instance_count = 20
  }

  template {
    service_account                  = google_service_account.extractor.email
    timeout                          = "1800s"
    max_instance_request_concurrency = 80

    scaling {
      max_instance_count = 4
    }

    containers {
      image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.koryta.repository_id}/capture-extractor"

      ports {
        name           = "http1"
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "2Gi"
        }
        cpu_idle          = true
        startup_cpu_boost = true
      }

      startup_probe {
        failure_threshold = 1
        period_seconds    = 240
        timeout_seconds   = 240

        tcp_socket {
          port = 8080
        }
      }
    }
  }

  lifecycle {
    prevent_destroy = true
    ignore_changes = [
      client,
      client_version,
      template[0].containers[0].image,
      template[0].containers[0].env,
    ]
  }
}
