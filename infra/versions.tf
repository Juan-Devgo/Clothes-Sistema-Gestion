terraform {
  # 1.11+: recursos efímeros y argumentos de solo escritura (la clave de la base no queda en el estado)
  required_version = ">= 1.11.0, < 2.0.0"

  required_providers {
    aws = {
      source = "hashicorp/aws"
      # 5.79+ trae min_capacity = 0 y seconds_until_auto_pause en Aurora Serverless v2
      version = "~> 6.74"
    }
    random = {
      source = "hashicorp/random"
      # 3.7+ trae el random_password efímero
      version = "~> 3.9"
    }
  }

  # Estado local (terraform.tfstate, ignorado por git). Para guardarlo en S3 cifrado ver README.md.
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Application = var.app_name
      ManagedBy   = "terraform"
    }
  }
}

# CloudFront solo acepta certificados de ACM en us-east-1
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"

  default_tags {
    tags = {
      Application = var.app_name
      ManagedBy   = "terraform"
    }
  }
}
