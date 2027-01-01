# Secret containers

resource "google_secret_manager_secret" "pesel_salt" {
  secret_id = "koryta-pesel-salt"

  replication {
    user_managed {
      replicas {
        location = "europe-central2"
      }
    }
  }
}

resource "google_secret_manager_secret" "firebase_web_api_key" {
  secret_id = "firebase-web-api-key"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret" "rejestr_io_key" {
  secret_id = "rejestr-io-key"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret" "openrouter_api_key" {
  secret_id = "openrouter-api-key"

  replication {
    auto {}
  }
}
