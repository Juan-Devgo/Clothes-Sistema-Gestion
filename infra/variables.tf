# Toda variable se puede dar con TF_VAR_<nombre> (ver .env.example) o en terraform.tfvars.

# ─── General ────────────────────────────────────────────────────────────────

variable "aws_region" {
  description = "Región de AWS donde se crea todo (CloudFront es global)."
  type        = string
  default     = "us-east-2"

  validation {
    condition     = can(regex("^[a-z]{2}(-gov)?-[a-z]+-\\d$", var.aws_region))
    error_message = "Debe ser una región de AWS, p. ej. us-east-1."
  }
}

variable "app_name" {
  description = "Prefijo de los nombres de los recursos (minúsculas, números y guiones)."
  type        = string
  default     = "clothes"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,19}$", var.app_name))
    error_message = "Debe empezar por una letra y tener de 2 a 20 minúsculas, números o guiones."
  }
}

# ─── Acceso ─────────────────────────────────────────────────────────────────

variable "allowed_ips" {
  description = "IP exactas o rangos CIDR (IPv4 o IPv6) que pueden entrar. El resto recibe 403 en CloudFront."
  type        = list(string)

  validation {
    condition     = length(var.allowed_ips) > 0
    error_message = "Debe haber al menos una IP o rango permitido."
  }

  validation {
    condition = alltrue([
      for entry in var.allowed_ips : (
        strcontains(entry, "/")
        ? can(cidrhost(entry, 0))
        : can(cidrhost("${entry}/32", 0)) || can(cidrhost("${entry}/128", 0))
      )
    ])
    error_message = "Cada entrada debe ser una IP (203.0.113.7, 2001:db8::1) o un rango CIDR (203.0.113.0/24, 2001:db8::/56)."
  }
}

variable "origin_verify_secret_version" {
  description = "Subirlo (2, 3…) rota el secreto de la cabecera x-origin-verify entre CloudFront y la función."
  type        = number
  default     = 1

  validation {
    condition     = var.origin_verify_secret_version >= 1 && floor(var.origin_verify_secret_version) == var.origin_verify_secret_version
    error_message = "Debe ser un entero mayor que 0."
  }
}

variable "enable_ipv6" {
  description = "Aceptar visitantes por IPv6 en CloudFront. Con true, allowed_ips debe incluir el prefijo IPv6 propio; si no, el navegador entra por IPv6 y recibe 403."
  type        = bool
  default     = false
}

# ─── Correo (SES) ───────────────────────────────────────────────────────────

variable "admin_email" {
  description = "Correo que recibe los códigos que aprueban registros (ADMIN_EMAIL). En el sandbox de SES debe estar verificado."
  type        = string

  validation {
    condition     = can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.admin_email))
    error_message = "Debe ser un correo válido."
  }
}

variable "ses_identity" {
  description = "Identidad de SES desde la que se envía: un dominio (example.com, con DKIM) o un correo (no-reply@example.com)."
  type        = string

  validation {
    condition     = can(regex("^([^@\\s]+@)?[a-z0-9-]+(\\.[a-z0-9-]+)+$", lower(var.ses_identity)))
    error_message = "Debe ser un dominio (example.com) o un correo (no-reply@example.com)."
  }
}

variable "smtp_from" {
  description = "Remitente (SMTP_FROM): \"correo\" o \"Nombre <correo>\". El correo debe ser la identidad de SES o de su dominio."
  type        = string

  validation {
    condition     = can(regex("^(?:[^<>]*<[^<>@\\s]+@[^<>@\\s]+>|[^<>@\\s]+@[^<>@\\s]+)$", trimspace(var.smtp_from)))
    error_message = "Debe ser \"correo\" o \"Nombre <correo>\"."
  }
}

# ─── Aplicación ─────────────────────────────────────────────────────────────

variable "session_ttl_hours" {
  description = "Duración de la sesión en horas (SESSION_TTL_HOURS). null: la del backend (168)."
  type        = number
  default     = null

  validation {
    condition     = var.session_ttl_hours == null || try(var.session_ttl_hours >= 1 && floor(var.session_ttl_hours) == var.session_ttl_hours, false)
    error_message = "Debe ser un número entero de horas mayor que 0."
  }
}

variable "photos_prefix" {
  description = "Carpeta de las fotos dentro del bucket (S3_PREFIX), p. ej. fotos. Vacío: la raíz del bucket."
  type        = string
  default     = ""

  validation {
    condition = alltrue([
      for segment in compact(split("/", var.photos_prefix)) :
      can(regex("^[A-Za-z0-9_.-]+$", segment)) && segment != "." && segment != ".."
    ])
    error_message = "Solo tramos con letras, números, -, _ o . separados por / (sin . ni ..)."
  }
}

variable "lambda_zip_path" {
  description = "Ruta del zip de la función (bun run build:lambda). null: clothes-backend/dist/lambda/clothes-backend-lambda-arm64.zip."
  type        = string
  default     = null
}

variable "lambda_memory_mb" {
  description = "Memoria de la función en MB (también escala la CPU)."
  type        = number
  default     = 1024

  validation {
    condition     = var.lambda_memory_mb >= 128 && var.lambda_memory_mb <= 10240
    error_message = "Debe estar entre 128 y 10240 MB."
  }
}

variable "log_retention_days" {
  description = "Días que se guardan los registros de la función en CloudWatch."
  type        = number
  default     = 14

  validation {
    condition     = contains([1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365], var.log_retention_days)
    error_message = "Debe ser 1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180 o 365."
  }
}

# ─── Base de datos (Aurora Serverless v2) ───────────────────────────────────

variable "aurora_engine_version" {
  description = "Versión de Aurora PostgreSQL. Pausa automática (0 ACU) desde 16.3; Data API desde 16.1. Ver: aws rds describe-db-engine-versions --engine aurora-postgresql."
  type        = string
  default     = "16.14"

  validation {
    condition     = can(regex("^1[6-9]\\.\\d+$", var.aurora_engine_version))
    error_message = "Debe ser una versión mayor.menor de Aurora PostgreSQL 16 o superior, p. ej. 16.14."
  }
}

variable "aurora_max_capacity" {
  description = "Capacidad máxima en ACU (de 0,5 en 0,5). La mínima es 0: la base se pausa sin uso."
  type        = number
  default     = 2

  validation {
    condition     = var.aurora_max_capacity >= 1 && var.aurora_max_capacity <= 256 && floor(var.aurora_max_capacity * 2) == var.aurora_max_capacity * 2
    error_message = "Debe estar entre 1 y 256, en pasos de 0,5."
  }
}

variable "aurora_seconds_until_auto_pause" {
  description = "Segundos sin conexiones antes de pausar la base (300 a 86400)."
  type        = number
  default     = 1200

  validation {
    condition     = var.aurora_seconds_until_auto_pause >= 300 && var.aurora_seconds_until_auto_pause <= 86400
    error_message = "Debe estar entre 300 y 86400."
  }
}

variable "aurora_backup_retention_days" {
  description = "Días de copias automáticas de la base (1 a 35). Hasta el tamaño de la base no cuestan."
  type        = number
  default     = 7

  validation {
    condition     = var.aurora_backup_retention_days >= 1 && var.aurora_backup_retention_days <= 35
    error_message = "Debe estar entre 1 y 35."
  }
}

variable "db_password_version" {
  description = "Subirlo (2, 3…) genera una clave nueva para la base y la guarda en Secrets Manager."
  type        = number
  default     = 1

  validation {
    condition     = var.db_password_version >= 1 && floor(var.db_password_version) == var.db_password_version
    error_message = "Debe ser un entero mayor que 0."
  }
}

variable "deletion_protection" {
  description = "Impide borrar la base (también con terraform destroy). Ponerlo en false y aplicar antes de destruir."
  type        = bool
  default     = true
}

variable "skip_final_snapshot" {
  description = "Al borrar la base, no sacar una copia final. Con false queda la copia <app_name>-final (se borra a mano)."
  type        = bool
  default     = false
}

# ─── Buckets y CloudFront ───────────────────────────────────────────────────

variable "force_destroy" {
  description = "Permite que terraform destroy borre los buckets con su contenido (fotos incluidas)."
  type        = bool
  default     = false
}

variable "domain_names" {
  description = "Dominios propios de la distribución (p. ej. [\"www.example.com\"]). Su DNS es externo: se crean a mano el CNAME de validación del certificado y el CNAME hacia CloudFront (ver salidas)."
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for d in var.domain_names : can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}$", d))])
    error_message = "Cada dominio debe ser un nombre en minúsculas, sin protocolo ni barra (p. ej. www.example.com)."
  }

  validation {
    condition     = length(distinct(var.domain_names)) == length(var.domain_names)
    error_message = "No repetir dominios."
  }
}

variable "price_class" {
  description = "Clase de precio de CloudFront: PriceClass_100 (América y Europa, la más barata), PriceClass_200 o PriceClass_All."
  type        = string
  default     = "PriceClass_100"

  validation {
    condition     = contains(["PriceClass_100", "PriceClass_200", "PriceClass_All"], var.price_class)
    error_message = "Debe ser PriceClass_100, PriceClass_200 o PriceClass_All."
  }
}

variable "access_log_retention_days" {
  description = "Días que se guardan los registros de acceso de S3 y CloudFront en el bucket de registros."
  type        = number
  default     = 30

  validation {
    condition     = var.access_log_retention_days >= 1
    error_message = "Debe ser al menos 1."
  }
}

# ─── Pruebas ────────────────────────────────────────────────────────────────

variable "create_test_resources" {
  description = "Crea un Aurora y un bucket para las pruebas de integración del backend (AURORA_TEST_*, S3_TEST_BUCKET), sin protección contra borrado."
  type        = bool
  default     = false
}
