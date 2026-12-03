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

  # Estado en S3 (bucket privado, versionado y cifrado, creado fuera de Terraform;
  # ver README.md, «Estado remoto»). use_lockfile: bloqueo nativo de S3, sin DynamoDB.
  backend "s3" {
    bucket       = "clothes-tfstate-869839986544"
    key          = "clothes/terraform.tfstate"
    region       = "us-east-2"
    encrypt      = true
    use_lockfile = true
  }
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
