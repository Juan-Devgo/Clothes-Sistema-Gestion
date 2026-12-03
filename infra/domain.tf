# Dominios propios (domain_names) con DNS externo: certificado de ACM en us-east-1
# validado por DNS. El apply espera la validación: crear en el DNS el CNAME de la
# salida acm_validation_records (o `aws acm describe-certificate`) mientras corre.

locals {
  custom_domain = length(var.domain_names) > 0
}

resource "aws_acm_certificate" "site" {
  count    = local.custom_domain ? 1 : 0
  provider = aws.us_east_1

  domain_name               = var.domain_names[0]
  subject_alternative_names = slice(var.domain_names, 1, length(var.domain_names))
  validation_method         = "DNS"

  lifecycle {
    # Cambiar los dominios crea el nuevo antes de soltar el que usa la distribución
    create_before_destroy = true
  }
}

resource "aws_acm_certificate_validation" "site" {
  count    = local.custom_domain ? 1 : 0
  provider = aws.us_east_1

  certificate_arn = aws_acm_certificate.site[0].arn

  timeouts {
    create = "2h"
  }
}
