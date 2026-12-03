# Correo por SES (SMTP, puerto 587). La identidad (dominio o correo) se verifica
# fuera de Terraform: con un dominio, los registros DKIM (salida ses_dkim_records)
# en su DNS; con un correo, el enlace que SES envía a ese buzón.
# Las credenciales SMTP son las de un usuario IAM que solo puede enviar desde
# SMTP_FROM. Quedan en el estado de Terraform (ver README.md).

locals {
  ses_identity          = lower(trimspace(var.ses_identity))
  ses_identity_is_email = strcontains(local.ses_identity, "@")
  ses_identity_domain   = local.ses_identity_is_email ? split("@", local.ses_identity)[1] : local.ses_identity

  smtp_from_address = lower(regex("[^<>\\s]+@[^<>\\s]+", var.smtp_from))
  admin_email       = lower(trimspace(var.admin_email))

  # En el sandbox de SES solo se envía a identidades verificadas: si el administrador
  # no está cubierto por la identidad de envío, se verifica también su correo
  admin_email_covered = local.ses_identity_is_email ? local.admin_email == local.ses_identity : endswith(local.admin_email, "@${local.ses_identity_domain}")

  ses_identity_arn = "arn:${local.partition}:ses:${var.aws_region}:${local.account_id}:identity"
}

resource "aws_sesv2_email_identity" "sender" {
  email_identity = local.ses_identity

  lifecycle {
    precondition {
      condition     = local.ses_identity_is_email ? local.smtp_from_address == local.ses_identity : endswith(local.smtp_from_address, "@${local.ses_identity_domain}")
      error_message = "El correo de smtp_from debe ser la identidad de SES (ses_identity) o de su dominio."
    }
  }
}

resource "aws_sesv2_email_identity" "admin" {
  count = local.admin_email_covered ? 0 : 1

  email_identity = local.admin_email
}

resource "aws_iam_user" "ses_smtp" {
  name = "${var.app_name}-ses-smtp"
  path = "/${var.app_name}/"
}

data "aws_iam_policy_document" "ses_smtp" {
  statement {
    sid     = "SendFromAppAddress"
    actions = ["ses:SendRawEmail"]
    # La identidad de envío y, en el sandbox, la del destinatario (el administrador)
    resources = distinct([
      "${local.ses_identity_arn}/${local.ses_identity}",
      "${local.ses_identity_arn}/${local.ses_identity_domain}",
      "${local.ses_identity_arn}/${local.admin_email}",
      "${local.ses_identity_arn}/${split("@", local.admin_email)[1]}",
    ])

    condition {
      test     = "StringEquals"
      variable = "ses:FromAddress"
      values   = [local.smtp_from_address]
    }
  }
}

resource "aws_iam_user_policy" "ses_smtp" {
  name   = "${var.app_name}-ses-send"
  user   = aws_iam_user.ses_smtp.name
  policy = data.aws_iam_policy_document.ses_smtp.json
}

# ses_smtp_password_v4 es la clave SMTP de la región del proveedor
resource "aws_iam_access_key" "ses_smtp" {
  user = aws_iam_user.ses_smtp.name
}
