# Recursos para las pruebas de integración del backend (opcionales, con
# create_test_resources = true): un Aurora con la Data API (AURORA_TEST_*) y un
# bucket (S3_TEST_BUCKET). Separados de producción y sin protecciones: se borran
# con terraform destroy (o create_test_resources = false) sin pasos previos.

locals {
  test_count       = var.create_test_resources ? 1 : 0
  test_db_name     = "${local.db_name}_test"
  test_db_username = "${local.test_db_name}_admin"
}

# ─── Aurora de pruebas ──────────────────────────────────────────────────────

ephemeral "random_password" "test_db" {
  count = local.test_count

  length  = 40
  special = false
}

resource "aws_secretsmanager_secret" "test_db" {
  count = local.test_count

  name_prefix             = "${var.app_name}-test-db-"
  description             = "Usuario maestro de la base de pruebas de ${var.app_name} (RDS Data API)"
  recovery_window_in_days = 0 # se borra en el acto: nada que conservar
}

resource "aws_secretsmanager_secret_version" "test_db" {
  count = local.test_count

  secret_id = aws_secretsmanager_secret.test_db[0].id
  secret_string_wo = jsonencode({
    engine   = "postgres"
    username = local.test_db_username
    password = ephemeral.random_password.test_db[0].result
    dbname   = local.test_db_name
  })
  secret_string_wo_version = var.db_password_version
}

# Comparte el grupo de subredes y el de seguridad (sin reglas) con producción
resource "aws_rds_cluster" "test_db" {
  count = local.test_count

  cluster_identifier = "${var.app_name}-test-db"
  engine             = "aurora-postgresql"
  engine_mode        = "provisioned"
  engine_version     = var.aurora_engine_version
  database_name      = local.test_db_name

  master_username            = local.test_db_username
  master_password_wo         = ephemeral.random_password.test_db[0].result
  master_password_wo_version = var.db_password_version

  enable_http_endpoint = true

  db_subnet_group_name   = aws_db_subnet_group.db.name
  vpc_security_group_ids = [aws_security_group.db.id]
  storage_encrypted      = true

  serverlessv2_scaling_configuration {
    min_capacity             = 0
    max_capacity             = 1
    seconds_until_auto_pause = var.aurora_seconds_until_auto_pause
  }

  # Sin protecciones: datos desechables
  backup_retention_period = 1
  deletion_protection     = false
  skip_final_snapshot     = true

  apply_immediately = true

  lifecycle {
    ignore_changes = [engine_version]
  }
}

resource "aws_rds_cluster_instance" "test_writer" {
  count = local.test_count

  identifier          = "${var.app_name}-test-db-writer"
  cluster_identifier  = aws_rds_cluster.test_db[0].id
  instance_class      = "db.serverless"
  engine              = aws_rds_cluster.test_db[0].engine
  engine_version      = aws_rds_cluster.test_db[0].engine_version
  publicly_accessible = false

  auto_minor_version_upgrade = true
  apply_immediately          = true

  lifecycle {
    ignore_changes = [engine_version]
  }
}

# ─── Bucket de pruebas ──────────────────────────────────────────────────────

# force_destroy: destroy lo borra aunque tenga objetos
resource "aws_s3_bucket" "test" {
  count = local.test_count

  bucket_prefix = "${var.app_name}-test-"
  force_destroy = true

  tags = {
    Purpose = "Pruebas de integración del backend"
  }
}

resource "aws_s3_bucket_public_access_block" "test" {
  count = local.test_count

  bucket                  = aws_s3_bucket.test[0].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "test" {
  count = local.test_count

  bucket = aws_s3_bucket.test[0].id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "test" {
  count = local.test_count

  bucket = aws_s3_bucket.test[0].id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
    bucket_key_enabled = true
  }
}

# Lo que una prueba interrumpida deje se borra solo al día siguiente
resource "aws_s3_bucket_lifecycle_configuration" "test" {
  count = local.test_count

  bucket = aws_s3_bucket.test[0].id

  rule {
    id     = "expire-test-objects"
    status = "Enabled"

    filter {}

    expiration {
      days = 1
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }
}

data "aws_iam_policy_document" "test_bucket" {
  count = local.test_count

  statement {
    sid       = "DenyInsecureTransport"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.test[0].arn, "${aws_s3_bucket.test[0].arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "test" {
  count = local.test_count

  bucket = aws_s3_bucket.test[0].id
  policy = data.aws_iam_policy_document.test_bucket[0].json

  depends_on = [aws_s3_bucket_public_access_block.test]
}
