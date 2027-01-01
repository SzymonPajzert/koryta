terraform {
  required_version = ">= 1.5"

  backend "gcs" {
    bucket = "koryta-pl-tfstate"
  }

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.12"
    }
  }
}
