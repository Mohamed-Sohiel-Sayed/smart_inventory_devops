terraform {
  # 1.11 or newer is needed for S3's built-in state locking (D-17).
  required_version = ">= 1.11"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    local = {
      source  = "hashicorp/local"
      version = "~> 2.5"
    }
    # Reads GitHub's webhook IP ranges (security.tf)
    http = {
      source  = "hashicorp/http"
      version = "~> 3.4"
    }
  }

  # The bucket name and region come from backend.hcl:
  #   terraform init -backend-config=backend.hcl
  backend "s3" {
    key          = "smart-inventory/terraform.tfstate"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project   = var.project
      ManagedBy = "terraform"
    }
  }
}
