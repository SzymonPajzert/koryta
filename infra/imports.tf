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
