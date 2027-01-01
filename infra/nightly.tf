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
  bucket = google_storage_bucket.crawled.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.nightly.email}"
}

resource "google_storage_bucket_iam_member" "nightly_crawled_creator" {
  bucket = google_storage_bucket.crawled.name
  role   = "roles/storage.objectCreator"
  member = "serviceAccount:${google_service_account.nightly.email}"
}

resource "google_storage_bucket_iam_member" "nightly_compressed_viewer" {
  bucket = google_storage_bucket.compressed.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.nightly.email}"
}

resource "google_storage_bucket_iam_member" "nightly_compressed_creator" {
  bucket = google_storage_bucket.compressed.name
  role   = "roles/storage.objectCreator"
  member = "serviceAccount:${google_service_account.nightly.email}"
}

resource "google_storage_bucket_iam_member" "nightly_sharedcache_viewer" {
  bucket = google_storage_bucket.sharedcache.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.nightly.email}"
}

resource "google_storage_bucket_iam_member" "nightly_sharedcache_creator" {
  bucket = google_storage_bucket.sharedcache.name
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

# --- Start and stop schedule ---

resource "google_compute_resource_policy" "nightly" {
  name        = "koryta-nightly"
  region      = var.region
  description = "koryta nightly run"

  instance_schedule_policy {
    time_zone = "Europe/Warsaw"

    vm_start_schedule {
      schedule = "15 2 * * *"
    }

    vm_stop_schedule {
      schedule = "0 7 * * *"
    }
  }
}

# --- Compute roles ---

resource "google_project_iam_member" "compute_system_instance_admin" {
  project = var.project_id
  role    = "roles/compute.instanceAdmin.v1"
  member  = "serviceAccount:service-735903577811@compute-system.iam.gserviceaccount.com"
}

# --- Site may start the VM ---

resource "google_project_iam_custom_role" "nightly_starter" {
  role_id     = "korytaNightlyStarter"
  title       = "Start the koryta-nightly VM"
  permissions = ["compute.instances.get", "compute.instances.start"]
}

resource "google_compute_instance_iam_member" "site_starts_nightly" {
  zone          = var.zone
  instance_name = google_compute_instance.nightly.name
  role          = google_project_iam_custom_role.nightly_starter.name
  member        = "serviceAccount:firebase-app-hosting-compute@koryta-pl.iam.gserviceaccount.com"
}

# --- VM ---

resource "google_compute_instance" "nightly" {
  name         = "koryta-nightly"
  machine_type = "e2-highmem-4"
  zone         = var.zone
  labels       = { purpose = "koryta-nightly" }

  resource_policies = [google_compute_resource_policy.nightly.id]

  boot_disk {
    device_name = "persistent-disk-0"

    initialize_params {
      image = "debian-cloud/debian-13"
      size  = 30
      type  = "pd-balanced"
    }
  }

  network_interface {
    subnetwork = "default"

    access_config {}
  }

  service_account {
    email  = google_service_account.nightly.email
    scopes = ["cloud-platform"]
  }

  shielded_instance_config {
    enable_secure_boot          = true
    enable_vtpm                 = true
    enable_integrity_monitoring = true
  }

  lifecycle {
    ignore_changes = [metadata, boot_disk[0].initialize_params[0].image]
  }
}
