output "cloudfront_url" {
  description = "URL de la aplicación (única entrada pública)."
  value       = "https://${aws_cloudfront_distribution.site.domain_name}"
}

output "app_urls" {
  description = "URL de la aplicación en cada dominio propio (vacío sin domain_names)."
  value       = [for d in var.domain_names : "https://${d}"]
}

output "domain_cname_records" {
  description = "CNAME a crear en el DNS de cada dominio propio para que apunte a CloudFront."
  value       = [for d in var.domain_names : "${d} CNAME ${aws_cloudfront_distribution.site.domain_name}"]
}

output "acm_validation_records" {
  description = "CNAME a crear en el DNS para validar el certificado de los dominios propios."
  value = local.custom_domain ? [
    for o in aws_acm_certificate.site[0].domain_validation_options :
    "${o.resource_record_name} CNAME ${o.resource_record_value}"
  ] : []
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

# ─── Pruebas (null sin create_test_resources) ───────────────────────────────

output "test_aurora_cluster_arn" {
  description = "AURORA_TEST_RESOURCE_ARN del backend."
  value       = one(aws_rds_cluster.test_db[*].arn)
}

output "test_aurora_secret_arn" {
  description = "AURORA_TEST_SECRET_ARN del backend."
  value       = one(aws_secretsmanager_secret.test_db[*].arn)
}

output "test_aurora_database" {
  description = "AURORA_TEST_DATABASE del backend."
  value       = one(aws_rds_cluster.test_db[*].database_name)
}

output "test_bucket" {
  description = "S3_TEST_BUCKET del backend."
  value       = one(aws_s3_bucket.test[*].id)
}
