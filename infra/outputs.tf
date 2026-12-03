output "cloudfront_url" {
  description = "URL de la aplicación (única entrada pública)."
  value       = "https://${aws_cloudfront_distribution.site.domain_name}"
}

output "cloudfront_distribution_id" {
  description = "Id de la distribución (para invalidar la caché)."
  value       = aws_cloudfront_distribution.site.id
}

output "lambda_function_name" {
  description = "Nombre de la función (para invocar la migración)."
  value       = aws_lambda_function.api.function_name
}

output "lambda_function_url" {
  description = "URL directa de la función. Sin la cabecera de CloudFront responde 403."
  value       = aws_lambda_function_url.api.function_url
}

output "lambda_log_group" {
  description = "Grupo de registros de la función en CloudWatch."
  value       = aws_cloudwatch_log_group.lambda.name
}

output "frontend_bucket" {
  description = "Bucket del frontend (deploy.sh sincroniza el build aquí)."
  value       = aws_s3_bucket.this["frontend"].id
}

output "photos_bucket" {
  description = "Bucket de las fotos de productos."
  value       = aws_s3_bucket.this["photos"].id
}

output "artifacts_bucket" {
  description = "Bucket del zip de la función."
  value       = aws_s3_bucket.this["artifacts"].id
}

output "logs_bucket" {
  description = "Bucket de los registros de acceso de S3 y CloudFront."
  value       = aws_s3_bucket.this["logs"].id
}

output "aurora_cluster_arn" {
  description = "ARN del clúster Aurora (AURORA_RESOURCE_ARN)."
  value       = aws_rds_cluster.db.arn
}

output "aurora_secret_arn" {
  description = "ARN del secreto de la base (AURORA_SECRET_ARN)."
  value       = aws_secretsmanager_secret.db.arn
}

output "aurora_database" {
  description = "Nombre de la base (AURORA_DATABASE)."
  value       = aws_rds_cluster.db.database_name
}

output "ses_identity" {
  description = "Identidad de SES que hay que verificar antes de enviar."
  value       = aws_sesv2_email_identity.sender.email_identity
}

output "ses_dkim_records" {
  description = "Registros CNAME de DKIM a crear en el DNS del dominio (vacío si la identidad es un correo)."
  value = local.ses_identity_is_email ? [] : [
    for token in flatten(aws_sesv2_email_identity.sender.dkim_signing_attributes[*].tokens) :
    "${token}._domainkey.${local.ses_identity_domain} CNAME ${token}.dkim.amazonses.com"
  ]
}

output "aws_region" {
  description = "Región del despliegue."
  value       = var.aws_region
}
