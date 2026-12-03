# La API: un ejecutable de Bun (runtime propio provided.al2023, arm64) detrás de
# la URL de la función. Solo CloudFront llega a ella: la función rechaza (403)
# lo que no trae la cabecera secreta x-origin-verify.

locals {
  function_name = "${var.app_name}-api"
  smtp_host     = "email-smtp.${var.aws_region}.amazonaws.com"

  lambda_environment = merge(
    {
      NODE_ENV                = "production"
      PERSISTENCE             = "postgres"
      POSTGRES_CLIENT         = "data-api"
      AURORA_RESOURCE_ARN     = aws_rds_cluster.db.arn
      AURORA_SECRET_ARN       = aws_secretsmanager_secret.db.arn
      AURORA_DATABASE         = aws_rds_cluster.db.database_name
      RUN_MIGRATIONS_ON_START = "false"
      STORAGE                 = "s3"
      S3_BUCKET               = aws_s3_bucket.this["photos"].id
      ORIGIN_VERIFY_HEADER    = local.origin_verify_header
      ORIGIN_VERIFY_SECRET    = random_password.origin_verify.result
      ADMIN_EMAIL             = var.admin_email
      SMTP_HOST               = local.smtp_host
      SMTP_PORT               = "587"
      SMTP_USERNAME           = aws_iam_access_key.ses_smtp.id
      SMTP_PASSWORD           = aws_iam_access_key.ses_smtp.ses_smtp_password_v4
      SMTP_FROM               = trimspace(var.smtp_from)
    },
    local.photos_prefix == "" ? {} : { S3_PREFIX = local.photos_prefix },
    var.session_ttl_hours == null ? {} : { SESSION_TTL_HOURS = tostring(var.session_ttl_hours) },
  )
}

# ─── Código ─────────────────────────────────────────────────────────────────

# El zip (~53 MB) pasa por S3: supera el límite de 50 MB de la subida directa a Lambda
resource "aws_s3_object" "lambda_zip" {
  bucket      = aws_s3_bucket.this["artifacts"].id
  key         = "lambda/clothes-backend-lambda-arm64.zip"
  source      = local.lambda_zip_path
  source_hash = filemd5(local.lambda_zip_path)

  depends_on = [aws_s3_bucket_versioning.artifacts]
}

# ─── Permisos ───────────────────────────────────────────────────────────────

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "lambda" {
  name               = "${local.function_name}-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

data "aws_iam_policy_document" "lambda" {
  statement {
    sid = "AuroraDataApi"
    actions = [
      "rds-data:ExecuteStatement",
      "rds-data:BatchExecuteStatement",
      "rds-data:BeginTransaction",
      "rds-data:CommitTransaction",
      "rds-data:RollbackTransaction",
    ]
    resources = [aws_rds_cluster.db.arn]
  }

  # El secreto usa la clave administrada de Secrets Manager: no hace falta kms:Decrypt
  statement {
    sid       = "AuroraSecret"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.db.arn]
  }

  statement {
    sid       = "PhotoObjects"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.this["photos"].arn}/${local.photos_prefix}*"]
  }

  # Sin ListBucket, una foto que no existe da AccessDenied (500) en vez de 404
  statement {
    sid       = "PhotoBucketList"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.this["photos"].arn]
  }
}

resource "aws_iam_role_policy" "lambda" {
  name   = "${local.function_name}-access"
  role   = aws_iam_role.lambda.id
  policy = data.aws_iam_policy_document.lambda.json
}

resource "aws_iam_role_policy_attachment" "lambda_logs" {
  role       = aws_iam_role.lambda.name
  policy_arn = "arn:${local.partition}:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

# ─── Función ────────────────────────────────────────────────────────────────

resource "aws_cloudwatch_log_group" "lambda" {
  name              = "/aws/lambda/${local.function_name}"
  retention_in_days = var.log_retention_days
}

resource "aws_lambda_function" "api" {
  function_name = local.function_name
  description   = "API de ${var.app_name} (Bun, runtime propio)"
  role          = aws_iam_role.lambda.arn

  runtime       = "provided.al2023"
  architectures = ["arm64"]
  # Informativo: el runtime propio ejecuta `bootstrap`, que no lee el handler
  handler = "lambda.handler"

  s3_bucket         = aws_s3_object.lambda_zip.bucket
  s3_key            = aws_s3_object.lambda_zip.key
  s3_object_version = aws_s3_object.lambda_zip.version_id
  source_code_hash  = filebase64sha256(local.lambda_zip_path)

  memory_size = var.lambda_memory_mb
  # Cubre el despertar de Aurora pausada (~15 s) más la consulta
  timeout = 30

  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.lambda.name
  }

  environment {
    variables = local.lambda_environment
  }

  depends_on = [
    aws_iam_role_policy.lambda,
    aws_iam_role_policy_attachment.lambda_logs,
  ]
}

# Pública a propósito (CloudFront no firma con OAC: un POST exigiría el hash del
# cuerpo); la protege la cabecera secreta. Con NONE, AWS agrega los permisos
# lambda:InvokeFunctionUrl e InvokeFunction (vía URL) para cualquiera.
resource "aws_lambda_function_url" "api" {
  function_name      = aws_lambda_function.api.function_name
  authorization_type = "NONE"
  invoke_mode        = "BUFFERED"
}
