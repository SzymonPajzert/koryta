# One-off imports of existing resources; remove after the first apply

# --- Nightly VM ---

import {
  to = google_service_account.nightly
  id = "projects/koryta-pl/serviceAccounts/koryta-nightly@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_service_account_iam_member.nightly_token_creator_self
  id = "projects/koryta-pl/serviceAccounts/koryta-nightly@koryta-pl.iam.gserviceaccount.com roles/iam.serviceAccountTokenCreator serviceAccount:koryta-nightly@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_project_iam_member.nightly_datastore_user
  id = "koryta-pl roles/datastore.user serviceAccount:koryta-nightly@koryta-pl.iam.gserviceaccount.com agent-tasks-only"
}

import {
  to = google_storage_bucket_iam_member.nightly_crawled_viewer
  id = "b/koryta-pl-crawled roles/storage.objectViewer serviceAccount:koryta-nightly@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_storage_bucket_iam_member.nightly_crawled_creator
  id = "b/koryta-pl-crawled roles/storage.objectCreator serviceAccount:koryta-nightly@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_storage_bucket_iam_member.nightly_compressed_viewer
  id = "b/koryta-pl-compressed roles/storage.objectViewer serviceAccount:koryta-nightly@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_storage_bucket_iam_member.nightly_compressed_creator
  id = "b/koryta-pl-compressed roles/storage.objectCreator serviceAccount:koryta-nightly@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_storage_bucket_iam_member.nightly_sharedcache_viewer
  id = "b/koryta-pl-sharedcache roles/storage.objectViewer serviceAccount:koryta-nightly@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_storage_bucket_iam_member.nightly_sharedcache_creator
  id = "b/koryta-pl-sharedcache roles/storage.objectCreator serviceAccount:koryta-nightly@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_secret_manager_secret_iam_member.nightly_pesel_salt
  id = "projects/koryta-pl/secrets/koryta-pesel-salt roles/secretmanager.secretAccessor serviceAccount:koryta-nightly@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_secret_manager_secret_iam_member.nightly_firebase_web_api_key
  id = "projects/koryta-pl/secrets/firebase-web-api-key roles/secretmanager.secretAccessor serviceAccount:koryta-nightly@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_secret_manager_secret_iam_member.nightly_rejestr_io_key
  id = "projects/koryta-pl/secrets/rejestr-io-key roles/secretmanager.secretAccessor serviceAccount:koryta-nightly@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_compute_resource_policy.nightly
  id = "projects/koryta-pl/regions/europe-central2/resourcePolicies/koryta-nightly"
}

import {
  to = google_project_iam_member.compute_system_instance_admin
  id = "koryta-pl roles/compute.instanceAdmin.v1 serviceAccount:service-735903577811@compute-system.iam.gserviceaccount.com"
}

import {
  to = google_project_iam_custom_role.nightly_starter
  id = "projects/koryta-pl/roles/korytaNightlyStarter"
}

import {
  to = google_compute_instance.nightly
  id = "projects/koryta-pl/zones/europe-central2-b/instances/koryta-nightly"
}

import {
  to = google_compute_instance_iam_member.site_starts_nightly
  id = "projects/koryta-pl/zones/europe-central2-b/instances/koryta-nightly projects/koryta-pl/roles/korytaNightlyStarter serviceAccount:firebase-app-hosting-compute@koryta-pl.iam.gserviceaccount.com"
}

# --- Secrets ---

import {
  to = google_secret_manager_secret.pesel_salt
  id = "projects/koryta-pl/secrets/koryta-pesel-salt"
}

import {
  to = google_secret_manager_secret.firebase_web_api_key
  id = "projects/koryta-pl/secrets/firebase-web-api-key"
}

import {
  to = google_secret_manager_secret.rejestr_io_key
  id = "projects/koryta-pl/secrets/rejestr-io-key"
}

import {
  to = google_secret_manager_secret.openrouter_api_key
  id = "projects/koryta-pl/secrets/openrouter-api-key"
}

# --- Storage ---

import {
  to = google_storage_bucket.crawled
  id = "koryta-pl/koryta-pl-crawled"
}

import {
  to = google_storage_bucket.compressed
  id = "koryta-pl/koryta-pl-compressed"
}

import {
  to = google_storage_bucket.sharedcache
  id = "koryta-pl/koryta-pl-sharedcache"
}

# --- Project APIs ---

import {
  to = google_project_service.artifactregistry
  id = "koryta-pl/artifactregistry.googleapis.com"
}

import {
  to = google_project_service.cloudbuild
  id = "koryta-pl/cloudbuild.googleapis.com"
}

import {
  to = google_project_service.cloudresourcemanager
  id = "koryta-pl/cloudresourcemanager.googleapis.com"
}

import {
  to = google_project_service.cloudtasks
  id = "koryta-pl/cloudtasks.googleapis.com"
}

import {
  to = google_project_service.compute
  id = "koryta-pl/compute.googleapis.com"
}

import {
  to = google_project_service.iam
  id = "koryta-pl/iam.googleapis.com"
}

import {
  to = google_project_service.iamcredentials
  id = "koryta-pl/iamcredentials.googleapis.com"
}

import {
  to = google_project_service.run
  id = "koryta-pl/run.googleapis.com"
}

import {
  to = google_project_service.secretmanager
  id = "koryta-pl/secretmanager.googleapis.com"
}

import {
  to = google_project_service.serviceusage
  id = "koryta-pl/serviceusage.googleapis.com"
}

import {
  to = google_project_service.storage
  id = "koryta-pl/storage.googleapis.com"
}

import {
  to = google_project_service.sts
  id = "koryta-pl/sts.googleapis.com"
}

# --- Workload Identity ---

import {
  to = google_iam_workload_identity_pool.github
  id = "projects/koryta-pl/locations/global/workloadIdentityPools/github"
}

import {
  to = google_iam_workload_identity_pool_provider.github_oidc
  id = "projects/koryta-pl/locations/global/workloadIdentityPools/github/providers/github-oidc"
}

# --- GitHub Actions ---

import {
  to = google_service_account.pipelines
  id = "projects/koryta-pl/serviceAccounts/koryta-pipelines@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_service_account_iam_member.pipelines_github_workload_identity
  id = "projects/koryta-pl/serviceAccounts/koryta-pipelines@koryta-pl.iam.gserviceaccount.com roles/iam.workloadIdentityUser principalSet://iam.googleapis.com/projects/735903577811/locations/global/workloadIdentityPools/github/attribute.repository/SzymonPajzert/koryta"
}

import {
  to = google_storage_bucket_iam_member.pipelines_crawled_viewer
  id = "b/koryta-pl-crawled roles/storage.objectViewer serviceAccount:koryta-pipelines@koryta-pl.iam.gserviceaccount.com"
}

# --- Dev workflow ---

import {
  to = google_service_account.dev_workflow
  id = "projects/koryta-pl/serviceAccounts/dev-workflow@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_project_iam_member.dev_workflow_itds
  id = "koryta-pl projects/koryta-pl/roles/koryta_pl_itds serviceAccount:dev-workflow@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_project_iam_member.dev_workflow_bigquery_data_viewer
  id = "koryta-pl roles/bigquery.dataViewer serviceAccount:dev-workflow@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_project_iam_member.dev_workflow_bigquery_job_user
  id = "koryta-pl roles/bigquery.jobUser serviceAccount:dev-workflow@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_project_iam_member.dev_workflow_cloudfunctions_viewer
  id = "koryta-pl roles/cloudfunctions.viewer serviceAccount:dev-workflow@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_project_iam_member.dev_workflow_compute_viewer
  id = "koryta-pl roles/compute.viewer serviceAccount:dev-workflow@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_project_iam_member.dev_workflow_logging_viewer
  id = "koryta-pl roles/logging.viewer serviceAccount:dev-workflow@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_project_iam_member.dev_workflow_monitoring_viewer
  id = "koryta-pl roles/monitoring.viewer serviceAccount:dev-workflow@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_project_iam_member.dev_workflow_run_viewer
  id = "koryta-pl roles/run.viewer serviceAccount:dev-workflow@koryta-pl.iam.gserviceaccount.com"
}

# --- Capture extractor ---

import {
  to = google_service_account.extractor
  id = "projects/koryta-pl/serviceAccounts/capture-extractor@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_service_account_iam_member.extractor_token_creator_self
  id = "projects/koryta-pl/serviceAccounts/capture-extractor@koryta-pl.iam.gserviceaccount.com roles/iam.serviceAccountTokenCreator serviceAccount:capture-extractor@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_service_account_iam_member.site_acts_as_extractor
  id = "projects/koryta-pl/serviceAccounts/capture-extractor@koryta-pl.iam.gserviceaccount.com roles/iam.serviceAccountUser serviceAccount:firebase-app-hosting-compute@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_project_iam_member.extractor_datastore_user
  id = "koryta-pl roles/datastore.user serviceAccount:capture-extractor@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_project_iam_member.site_enqueues_extractions
  id = "koryta-pl roles/cloudtasks.enqueuer serviceAccount:firebase-app-hosting-compute@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_storage_bucket_iam_member.extractor_crawled_viewer
  id = "b/koryta-pl-crawled roles/storage.objectViewer serviceAccount:capture-extractor@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_storage_bucket_iam_member.extractor_sharedcache_viewer
  id = "b/koryta-pl-sharedcache roles/storage.objectViewer serviceAccount:capture-extractor@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_storage_bucket_iam_member.site_crawled_creator
  id = "b/koryta-pl-crawled roles/storage.objectCreator serviceAccount:firebase-app-hosting-compute@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_secret_manager_secret_iam_member.extractor_openrouter_api_key
  id = "projects/koryta-pl/secrets/openrouter-api-key roles/secretmanager.secretAccessor serviceAccount:capture-extractor@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_cloud_run_v2_service_iam_member.extractor_invokes_itself
  id = "projects/koryta-pl/locations/europe-central2/services/capture-extractor roles/run.invoker serviceAccount:capture-extractor@koryta-pl.iam.gserviceaccount.com"
}

import {
  to = google_cloud_tasks_queue.article_extraction
  id = "projects/koryta-pl/locations/europe-central2/queues/article-extraction"
}

import {
  to = google_artifact_registry_repository.koryta
  id = "projects/koryta-pl/locations/europe-central2/repositories/koryta"
}

import {
  to = google_cloud_run_v2_service.extractor
  id = "projects/koryta-pl/locations/europe-central2/services/capture-extractor"
}
