# Aurora Serverless v2 (PostgreSQL) con la RDS Data API. La función no está en
# una VPC: la Data API es HTTPS con IAM, sin camino de red hasta la base. La VPC
# por defecto solo da las subredes que exige el grupo de subredes; el grupo de
# seguridad no admite ninguna conexión.

locals {
  db_name     = replace(var.app_name, "-", "_")
  db_username = "${local.db_name}_admin"
}

data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }

  filter {
    name   = "default-for-az"
    values = ["true"]
  }
}

resource "aws_db_subnet_group" "db" {
  name        = "${var.app_name}-db"
  description = "Subredes de la base de ${var.app_name} (sin acceso de red: se usa la Data API)"
  subnet_ids  = data.aws_subnets.default.ids
}

# Sin reglas de entrada ni de salida (Terraform quita la salida abierta por defecto)
resource "aws_security_group" "db" {
  name        = "${var.app_name}-db"
  description = "Base de ${var.app_name}: sin conexiones de red, solo la Data API"
  vpc_id      = data.aws_vpc.default.id
}

# ─── Credenciales ───────────────────────────────────────────────────────────

# Efímera: la clave no queda en el estado. Se envía solo cuando cambia
# db_password_version, a la vez a la base y al secreto.
ephemeral "random_password" "db" {
  length  = 40
  special = false
}

# Secreto explícito (usuario y clave) en el formato que lee la Data API
resource "aws_secretsmanager_secret" "db" {
  name_prefix             = "${var.app_name}-db-"
  description             = "Usuario maestro de la base de ${var.app_name} (lo usa la RDS Data API)"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "db" {
  secret_id = aws_secretsmanager_secret.db.id
  secret_string_wo = jsonencode({
    engine   = "postgres"
    username = local.db_username
    password = ephemeral.random_password.db.result
    dbname   = local.db_name
  })
  secret_string_wo_version = var.db_password_version
}

# ─── Clúster ────────────────────────────────────────────────────────────────

resource "aws_rds_cluster" "db" {
  cluster_identifier = "${var.app_name}-db"
  engine             = "aurora-postgresql"
  engine_mode        = "provisioned"
  engine_version     = var.aurora_engine_version
  database_name      = local.db_name

  master_username            = local.db_username
  master_password_wo         = ephemeral.random_password.db.result
  master_password_wo_version = var.db_password_version

  # RDS Data API
  enable_http_endpoint = true

  db_subnet_group_name   = aws_db_subnet_group.db.name
  vpc_security_group_ids = [aws_security_group.db.id]
  storage_encrypted      = true

  serverlessv2_scaling_configuration {
    # 0 ACU: sin uso se pausa y no cobra cómputo; la primera petición la despierta (~15 s)
    min_capacity             = 0
    max_capacity             = var.aurora_max_capacity
    seconds_until_auto_pause = var.aurora_seconds_until_auto_pause
  }

  backup_retention_period      = var.aurora_backup_retention_days
  preferred_backup_window      = "07:00-08:00"         # UTC: 2 a 3 a. m. en Bogotá
  preferred_maintenance_window = "sun:08:30-sun:09:30" # UTC
  copy_tags_to_snapshot        = true

  deletion_protection       = var.deletion_protection
  skip_final_snapshot       = var.skip_final_snapshot
  final_snapshot_identifier = var.skip_final_snapshot ? null : "${var.app_name}-final"

  apply_immediately = true

  lifecycle {
    # Las actualizaciones menores automáticas cambian la versión; no se deshacen
    ignore_changes = [engine_version]
  }
}

resource "aws_rds_cluster_instance" "writer" {
  identifier          = "${var.app_name}-db-writer"
  cluster_identifier  = aws_rds_cluster.db.id
  instance_class      = "db.serverless"
  engine              = aws_rds_cluster.db.engine
  engine_version      = aws_rds_cluster.db.engine_version
  publicly_accessible = false

  auto_minor_version_upgrade = true
  apply_immediately          = true

  lifecycle {
    ignore_changes = [engine_version]
  }
}
