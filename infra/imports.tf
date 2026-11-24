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
