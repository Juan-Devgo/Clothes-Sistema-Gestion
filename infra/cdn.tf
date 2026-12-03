# CloudFront: la única entrada pública. Por defecto sirve el frontend desde S3
# (OAC); /api/* y /health van a la URL de la función. Una CloudFront Function en
# todos los comportamientos deja pasar solo las IP permitidas y, fuera de la API,
# manda las rutas de la SPA a /index.html. Sin respuestas de error propias de la
# distribución: reemplazarían los 403/404 en JSON de la API.

locals {
  origin_verify_header = "x-origin-verify"

  frontend_origin_id = "frontend"
  api_origin_id      = "api"
  api_path_patterns  = ["/api/*", "/health"]

  # La función tiene una lista vacía que se reemplaza por allowed_ips (ver tests/)
  viewer_request_source      = file("${path.module}/cloudfront/viewer-request.js")
  viewer_request_placeholder = "const ALLOWED = [];"
  viewer_request_code = replace(
    local.viewer_request_source,
    local.viewer_request_placeholder,
    "const ALLOWED = ${jsonencode([for entry in var.allowed_ips : trimspace(entry)])};",
  )

  # https://<id>.lambda-url.<región>.on.aws/ → <id>.lambda-url.<región>.on.aws
  function_url_host = split("/", aws_lambda_function_url.api.function_url)[2]
}

# Secreto que CloudFront agrega a cada petición a la función (ORIGIN_VERIFY_SECRET)
resource "random_password" "origin_verify" {
  length  = 64
  special = false

  keepers = {
    version = var.origin_verify_secret_version
  }
}

resource "aws_cloudfront_function" "viewer_request" {
  name    = "${var.app_name}-viewer-request"
  comment = "Filtro de IP y rutas de la SPA"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = local.viewer_request_code

  lifecycle {
    precondition {
      condition     = length(split(local.viewer_request_placeholder, local.viewer_request_source)) == 2
      error_message = "cloudfront/viewer-request.js debe tener una sola vez la línea \"const ALLOWED = [];\"."
    }
  }
}

resource "aws_cloudfront_origin_access_control" "frontend" {
  name                              = "${var.app_name}-frontend"
  description                       = "CloudFront lee el bucket del frontend"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

data "aws_cloudfront_cache_policy" "caching_optimized" {
  name = "Managed-CachingOptimized"
}

data "aws_cloudfront_cache_policy" "caching_disabled" {
  name = "Managed-CachingDisabled"
}

# Todo menos Host: la URL de la función exige su propio Host
data "aws_cloudfront_origin_request_policy" "all_viewer_except_host" {
  name = "Managed-AllViewerExceptHostHeader"
}

data "aws_cloudfront_response_headers_policy" "security_headers" {
  name = "Managed-SecurityHeadersPolicy"
}

resource "aws_cloudfront_distribution" "site" {
  enabled             = true
  comment             = "${var.app_name}: frontend y API"
  is_ipv6_enabled     = var.enable_ipv6
  http_version        = "http2and3"
  price_class         = var.price_class
  default_root_object = "index.html"
  aliases             = var.domain_names

  origin {
    origin_id                = local.frontend_origin_id
    domain_name              = aws_s3_bucket.this["frontend"].bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.frontend.id
  }

  origin {
    origin_id   = local.api_origin_id
    domain_name = local.function_url_host

    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
      # Más que el tiempo máximo de la función (30 s)
      origin_read_timeout = 45
    }

    custom_header {
      name  = local.origin_verify_header
      value = random_password.origin_verify.result
    }
  }

  default_cache_behavior {
    target_origin_id           = local.frontend_origin_id
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.caching_optimized.id
    response_headers_policy_id = data.aws_cloudfront_response_headers_policy.security_headers.id

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.viewer_request.arn
    }
  }

  dynamic "ordered_cache_behavior" {
    for_each = local.api_path_patterns

    content {
      path_pattern               = ordered_cache_behavior.value
      target_origin_id           = local.api_origin_id
      viewer_protocol_policy     = "redirect-to-https"
      allowed_methods            = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
      cached_methods             = ["GET", "HEAD"]
      cache_policy_id            = data.aws_cloudfront_cache_policy.caching_disabled.id
      origin_request_policy_id   = data.aws_cloudfront_origin_request_policy.all_viewer_except_host.id
      response_headers_policy_id = data.aws_cloudfront_response_headers_policy.security_headers.id

      function_association {
        event_type   = "viewer-request"
        function_arn = aws_cloudfront_function.viewer_request.arn
      }
    }
  }

  logging_config {
    bucket          = aws_s3_bucket.this["logs"].bucket_domain_name
    prefix          = "cloudfront/"
    include_cookies = false
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  # Sin domain_names: *.cloudfront.net con su certificado. Con ellos: el de ACM (domain.tf), por SNI
  viewer_certificate {
    cloudfront_default_certificate = !local.custom_domain
    acm_certificate_arn            = local.custom_domain ? aws_acm_certificate_validation.site[0].certificate_arn : null
    ssl_support_method             = local.custom_domain ? "sni-only" : null
    minimum_protocol_version       = local.custom_domain ? "TLSv1.2_2021" : null
  }

  depends_on = [aws_s3_bucket_ownership_controls.this]
}
