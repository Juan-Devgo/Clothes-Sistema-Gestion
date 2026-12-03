# Datos comunes. Cada parte vive en su archivo: storage.tf (S3), database.tf
# (Aurora), lambda.tf (API), cdn.tf (CloudFront), email.tf (SES).

data "aws_caller_identity" "current" {}

data "aws_partition" "current" {}

locals {
  account_id = data.aws_caller_identity.current.account_id
  partition  = data.aws_partition.current.partition

  lambda_zip_path = coalesce(var.lambda_zip_path, "${path.module}/../clothes-backend/dist/lambda/clothes-backend-lambda-arm64.zip")

  # `fotos`, `/fotos/` → `fotos/`; vacío → sin prefijo (igual que el backend)
  photos_prefix_segments = compact(split("/", var.photos_prefix))
  photos_prefix          = length(local.photos_prefix_segments) > 0 ? "${join("/", local.photos_prefix_segments)}/" : ""
}
