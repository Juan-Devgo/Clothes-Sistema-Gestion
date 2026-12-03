# Plan completo sin AWS: el proveedor de AWS es un doble (mock_provider), así que
# no hacen falta credenciales. `terraform test` (ver README.md).

mock_provider "aws" {
  alias = "us_east_1"
}

mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = {
      account_id = "123456789012"
    }
  }

  mock_data "aws_partition" {
    defaults = {
      partition = "aws"
    }
  }

  mock_data "aws_iam_policy_document" {
    defaults = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }

  mock_resource "aws_iam_role" {
    defaults = {
      arn = "arn:aws:iam::123456789012:role/clothes-api-role"
    }
  }

  mock_resource "aws_s3_bucket" {
    defaults = {
      arn                         = "arn:aws:s3:::clothes-bucket"
      bucket_domain_name          = "clothes-bucket.s3.amazonaws.com"
      bucket_regional_domain_name = "clothes-bucket.s3.us-east-1.amazonaws.com"
    }
  }

  mock_resource "aws_rds_cluster" {
    defaults = {
      arn = "arn:aws:rds:us-east-1:123456789012:cluster:clothes-db"
    }
  }

  mock_resource "aws_secretsmanager_secret" {
    defaults = {
      arn = "arn:aws:secretsmanager:us-east-1:123456789012:secret:clothes-db-abc"
    }
  }

  mock_resource "aws_cloudfront_function" {
    defaults = {
      arn = "arn:aws:cloudfront::123456789012:function/clothes-viewer-request"
    }
  }

  mock_resource "aws_cloudfront_distribution" {
    defaults = {
      arn         = "arn:aws:cloudfront::123456789012:distribution/E123"
      domain_name = "d123.cloudfront.net"
    }
  }

  mock_resource "aws_lambda_function_url" {
    defaults = {
      function_url = "https://abc123.lambda-url.us-east-1.on.aws/"
    }
  }
}

variables {
  allowed_ips  = ["203.0.113.7", "2001:db8:abcd:12::/64"]
  admin_email  = "admin@example.com"
  ses_identity = "example.com"
  smtp_from    = "Clothes <no-reply@example.com>"
  # Cualquier archivo existente: el plan solo calcula su hash
  lambda_zip_path = "README.md"
}

run "plan_completo" {
  command = apply

  assert {
    condition     = strcontains(aws_cloudfront_function.viewer_request.code, "const ALLOWED = [\"203.0.113.7\",\"2001:db8:abcd:12::/64\"];")
    error_message = "La CloudFront Function debe llevar la lista de IP."
  }

  assert {
    condition     = !strcontains(aws_cloudfront_function.viewer_request.code, "const ALLOWED = [];")
    error_message = "No debe quedar la lista vacía en la CloudFront Function."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.is_ipv6_enabled == false
    error_message = "IPv6 debe estar apagado por defecto."
  }

  assert {
    condition     = [for origin in aws_cloudfront_distribution.site.origin : origin.domain_name if origin.origin_id == "api"] == ["abc123.lambda-url.us-east-1.on.aws"]
    error_message = "El origen de la API debe ser el host de la URL de la función."
  }

  assert {
    condition     = [for behavior in aws_cloudfront_distribution.site.ordered_cache_behavior : behavior.path_pattern] == ["/api/*", "/health"]
    error_message = "La API debe ir por /api/* y /health."
  }

  assert {
    condition     = length(aws_cloudfront_distribution.site.custom_error_response) == 0
    error_message = "Sin respuestas de error de la distribución: reemplazarían los errores JSON de la API."
  }

  assert {
    condition = alltrue([
      for key, value in {
        NODE_ENV                = "production"
        PERSISTENCE             = "postgres"
        POSTGRES_CLIENT         = "data-api"
        STORAGE                 = "s3"
        RUN_MIGRATIONS_ON_START = "false"
        SMTP_HOST               = "email-smtp.us-east-2.amazonaws.com"
        SMTP_PORT               = "587"
        SMTP_FROM               = "Clothes <no-reply@example.com>"
        ADMIN_EMAIL             = "admin@example.com"
      } : aws_lambda_function.api.environment[0].variables[key] == value
    ])
    error_message = "Variables de la función incorrectas."
  }

  assert {
    condition     = length(aws_lambda_function.api.environment[0].variables["ORIGIN_VERIFY_SECRET"]) >= 32
    error_message = "El secreto de origen debe tener al menos 32 caracteres."
  }

  assert {
    condition     = !contains(keys(aws_lambda_function.api.environment[0].variables), "S3_PREFIX") && !contains(keys(aws_lambda_function.api.environment[0].variables), "SESSION_TTL_HOURS")
    error_message = "Las opcionales sin definir no deben pasar a la función."
  }

  assert {
    condition     = aws_lambda_function.api.runtime == "provided.al2023" && tolist(aws_lambda_function.api.architectures) == tolist(["arm64"]) && aws_lambda_function.api.timeout == 30 && aws_lambda_function.api.memory_size == 1024
    error_message = "Configuración de la función incorrecta."
  }

  assert {
    condition     = aws_lambda_function_url.api.authorization_type == "NONE" && aws_lambda_function_url.api.invoke_mode == "BUFFERED"
    error_message = "La URL de la función debe ser NONE y BUFFERED."
  }

  assert {
    condition     = aws_rds_cluster.db.serverlessv2_scaling_configuration[0].min_capacity == 0 && aws_rds_cluster.db.serverlessv2_scaling_configuration[0].max_capacity == 2
    error_message = "Aurora debe escalar de 0 a 2 ACU."
  }

  assert {
    condition     = aws_rds_cluster.db.enable_http_endpoint && aws_rds_cluster.db.storage_encrypted && aws_rds_cluster.db.deletion_protection
    error_message = "Aurora debe tener la Data API, cifrado y protección contra borrado."
  }

  assert {
    condition     = length(aws_sesv2_email_identity.admin) == 0
    error_message = "El administrador del mismo dominio no necesita otra identidad."
  }

}

run "opcionales_e_ipv6" {
  command = plan

  variables {
    enable_ipv6       = true
    photos_prefix     = "/fotos/prod/"
    session_ttl_hours = 24
    ses_identity      = "no-reply@example.com"
    smtp_from         = "no-reply@example.com"
    admin_email       = "owner@example.org"
  }

  assert {
    condition     = aws_cloudfront_distribution.site.is_ipv6_enabled
    error_message = "IPv6 debe encenderse con enable_ipv6."
  }

  assert {
    condition     = aws_lambda_function.api.environment[0].variables["S3_PREFIX"] == "fotos/prod/" && aws_lambda_function.api.environment[0].variables["SESSION_TTL_HOURS"] == "24"
    error_message = "Las opcionales definidas deben pasar a la función, el prefijo normalizado."
  }

  assert {
    condition     = length(aws_sesv2_email_identity.admin) == 1
    error_message = "Un administrador fuera de la identidad de envío debe verificarse (sandbox)."
  }

  assert {
    condition     = length(output.ses_dkim_records) == 0
    error_message = "Una identidad de correo no tiene registros DKIM que crear."
  }
}

run "remitente_fuera_de_la_identidad" {
  command = plan

  variables {
    smtp_from = "Clothes <no-reply@otro.com>"
  }

  expect_failures = [aws_sesv2_email_identity.sender]
}

run "ip_invalida" {
  command = plan

  variables {
    allowed_ips = ["203.0.113.7", "300.1.1.1"]
  }

  expect_failures = [var.allowed_ips]
}

run "sin_ips" {
  command = plan

  variables {
    allowed_ips = []
  }

  expect_failures = [var.allowed_ips]
}

run "prefijo_de_fotos_invalido" {
  command = plan

  variables {
    photos_prefix = "fotos/../otra"
  }

  expect_failures = [var.photos_prefix]
}

run "sin_recursos_de_pruebas" {
  command = plan

  assert {
    condition     = length(aws_rds_cluster.test_db) == 0 && length(aws_s3_bucket.test) == 0 && output.test_bucket == null
    error_message = "Sin create_test_resources no se crea nada de pruebas."
  }
}

run "recursos_de_pruebas" {
  command = plan

  variables {
    create_test_resources = true
  }

  assert {
    condition     = !aws_rds_cluster.test_db[0].deletion_protection && aws_rds_cluster.test_db[0].skip_final_snapshot
    error_message = "El Aurora de pruebas no debe tener protecciones."
  }

  assert {
    condition     = aws_rds_cluster.test_db[0].enable_http_endpoint && aws_rds_cluster.test_db[0].database_name == "clothes_test"
    error_message = "El Aurora de pruebas necesita la Data API y su propia base."
  }

  assert {
    condition     = aws_s3_bucket.test[0].force_destroy && aws_secretsmanager_secret.test_db[0].recovery_window_in_days == 0
    error_message = "El bucket y el secreto de pruebas deben borrarse sin pasos previos."
  }

  assert {
    condition     = aws_rds_cluster.db.deletion_protection && !aws_s3_bucket.this["photos"].force_destroy
    error_message = "Producción conserva sus protecciones."
  }
}

run "dominio_propio" {
  command = plan

  variables {
    domain_names = ["www.example.com", "app.example.com"]
  }

  assert {
    condition     = toset(aws_cloudfront_distribution.site.aliases) == toset(["www.example.com", "app.example.com"])
    error_message = "Los dominios propios deben ser alias de la distribución."
  }

  assert {
    condition     = aws_acm_certificate.site[0].domain_name == "www.example.com" && toset(aws_acm_certificate.site[0].subject_alternative_names) == toset(["app.example.com"]) && aws_acm_certificate.site[0].validation_method == "DNS"
    error_message = "El certificado cubre los dominios y se valida por DNS."
  }

  assert {
    condition     = !aws_cloudfront_distribution.site.viewer_certificate[0].cloudfront_default_certificate && aws_cloudfront_distribution.site.viewer_certificate[0].ssl_support_method == "sni-only"
    error_message = "Con dominios propios se usa el certificado de ACM por SNI."
  }

  assert {
    condition     = output.app_urls == ["https://www.example.com", "https://app.example.com"]
    error_message = "Una URL por dominio."
  }
}

run "dominio_invalido" {
  command = plan

  variables {
    domain_names = ["https://www.example.com/"]
  }

  expect_failures = [var.domain_names]
}
