# infra

Infraestructura de clothes en AWS con Terraform, en una sola región (`us-east-2` por defecto):

```
navegador (IP permitida) ──► CloudFront ──┬─► S3 frontend (privado, OAC)        comportamiento por defecto
                             │            └─► URL de la función Lambda           /api/*, /health
                             │                 (cabecera secreta x-origin-verify)
                             └─ CloudFront Function: 403 fuera de allowed_ips;
                                rutas de la SPA → /index.html

Lambda (Bun, provided.al2023, arm64) ──► Aurora Serverless v2 PostgreSQL (RDS Data API, 0–2 ACU)
                                     ──► S3 fotos
                                     ──► SES por SMTP (587)
```

| Archivo | Qué crea |
|---|---|
| `versions.tf` | Versiones de Terraform y proveedores; estado en S3 |
| `variables.tf` | Entradas (todas como `TF_VAR_*`) |
| `storage.tf` | Buckets: frontend, fotos, artefactos (zip de la función), registros |
| `database.tf` | Aurora Serverless v2 con Data API, secreto de la base, grupo de subredes y de seguridad |
| `lambda.tf` | Función, URL de la función, rol y registros en CloudWatch |
| `cdn.tf` | CloudFront, OAC, CloudFront Function (`cloudfront/viewer-request.js`), secreto de origen |
| `email.tf` | Identidad de SES y usuario IAM con las credenciales SMTP |
| `outputs.tf` | URL, nombres de buckets, función, ARN del clúster… |
| `deploy.sh` | Compila, aplica, sube el frontend, invalida la caché y migra |

## Requisitos

- Terraform ≥ 1.11 (probado con 1.17), AWS CLI v2, Bun y `zip`.
- Credenciales de AWS en la CLI (`AWS_PROFILE`, SSO…) con permisos para crear lo anterior.
- La VPC por defecto en la región (la base usa sus subredes; si se borró:
  `aws ec2 create-default-vpc`).
- Una región con SES y Data API para Aurora PostgreSQL (us-east-2 las tiene).

## Variables

Todas se dan como variables de entorno `TF_VAR_<nombre>` (o en `terraform.tfvars`, ver
`terraform.tfvars.example`). `cp infra/.env.example infra/.env` y completar; `deploy.sh` lo carga solo.
Para usar `terraform` a mano: `set -a; source infra/.env; set +a`.

| Variable | Por defecto | Qué es |
|---|---|---|
| `TF_VAR_allowed_ips` | **obligatoria** | Lista HCL de IP o CIDR, IPv4 o IPv6: `'["203.0.113.7", "2001:db8:abcd:12::/64"]'` |
| `TF_VAR_admin_email` | **obligatoria** | `ADMIN_EMAIL`: recibe los códigos de registro |
| `TF_VAR_ses_identity` | **obligatoria** | Dominio (`example.com`) o correo (`no-reply@example.com`) de SES |
| `TF_VAR_smtp_from` | **obligatoria** | `SMTP_FROM`: `"Clothes <no-reply@example.com>"`, de la identidad anterior |
| `TF_VAR_aws_region` | `us-east-2` | Región |
| `TF_VAR_app_name` | `clothes` | Prefijo de los nombres |
| `TF_VAR_enable_ipv6` | `false` | IPv6 en CloudFront (ver «Cambiar las IP permitidas») |
| `TF_VAR_session_ttl_hours` | (168) | `SESSION_TTL_HOURS` |
| `TF_VAR_photos_prefix` | (raíz) | `S3_PREFIX`: carpeta de las fotos en el bucket |
| `TF_VAR_lambda_memory_mb` | `1024` | Memoria de la función |
| `TF_VAR_log_retention_days` | `14` | Días de registros de la función |
| `TF_VAR_origin_verify_secret_version` | `1` | Subirlo rota el secreto de origen |
| `TF_VAR_aurora_engine_version` | `16.14` | Versión de Aurora PostgreSQL (≥ 16.3 para pausarse) |
| `TF_VAR_aurora_max_capacity` | `2` | ACU máximas (la mínima es 0) |
| `TF_VAR_aurora_seconds_until_auto_pause` | `1200` | Segundos sin conexiones antes de pausarse |
| `TF_VAR_aurora_backup_retention_days` | `7` | Días de copias automáticas |
| `TF_VAR_db_password_version` | `1` | Subirlo cambia la clave de la base |
| `TF_VAR_deletion_protection` | `true` | Protección contra borrado de la base |
| `TF_VAR_skip_final_snapshot` | `false` | Sin copia final al borrar la base |
| `TF_VAR_force_destroy` | `false` | `destroy` borra los buckets con su contenido |
| `TF_VAR_domain_names` | `[]` | Dominios propios de CloudFront (ver «Dominio propio») |
| `TF_VAR_price_class` | `PriceClass_100` | Clase de precio de CloudFront |
| `TF_VAR_access_log_retention_days` | `30` | Días de registros de acceso de S3 y CloudFront |
| `TF_VAR_create_test_resources` | `false` | Aurora y bucket para las pruebas del backend, sin protecciones (ver «Recursos de pruebas») |

Una variable vacía (`TF_VAR_x=`) no vale para Terraform en números y booleanos: en `.env` se dejan
comentadas las que no se usan (`deploy.sh` además ignora las vacías).

Las variables de la función (`PERSISTENCE=postgres`, `AURORA_*`, `STORAGE=s3`, `S3_BUCKET`,
`ORIGIN_VERIFY_SECRET`, `SMTP_*`…) las arma Terraform (`lambda.tf`); no se configuran a mano.

## Primer despliegue

1. **Variables:** `cp infra/.env.example infra/.env` y completar las obligatorias. La IP propia:
   `curl -4 https://checkip.amazonaws.com`.
2. **Desplegar:** `infra/deploy.sh` (pide confirmar el plan de Terraform). Compila la función
   (`bun run build:lambda`) y el frontend (`bun run build.ts --public-path=/`), aplica Terraform (la
   primera vez Aurora tarda unos 10 minutos), sube el frontend, invalida la caché y migra la base.
3. **Verificar la identidad de SES** (se crea en el paso anterior):
   - Dominio: crear en su DNS los CNAME de `terraform -chdir=infra output ses_dkim_records`.
   - Correo: abrir el enlace que SES envía a ese buzón.
   - **Sandbox:** una cuenta nueva de SES solo envía a identidades verificadas. Si `admin_email` no es
     de la identidad de envío, Terraform la crea también y SES manda un enlace de verificación a ese
     correo. Para enviar a cualquiera hay que pedir acceso de producción en la consola de SES.
4. **Probar:** abrir `terraform -chdir=infra output -raw cloudfront_url` (CloudFront tarda unos
   minutos en desplegarse). `curl <url>/health` desde una IP permitida → `{"status":"ok"}`; desde
   otra → 403. Registrarse: el código llega a `admin_email`.

La migración es un paso de `deploy.sh` (`infra/deploy.sh migrate` la repite sola) y no un recurso de
Terraform: queda a la vista en la salida, se puede reintentar sin aplicar nada y su resultado no va al
estado. Invoca la función con `{"action":"migrate"}` y muestra `{"applied":[…]}`. Si la base estaba
pausada tarda unos 15 s más; si se agota el tiempo, repetirla.

## Actualizar

- Todo: `infra/deploy.sh` (o `AUTO_APPROVE=1 infra/deploy.sh` sin preguntar).
- Solo el backend: `infra/deploy.sh apply && infra/deploy.sh migrate`.
- Solo el frontend: `infra/deploy.sh frontend`. `index.html` va con `Cache-Control: no-cache`; los
  demás archivos llevan hash en el nombre y van con `max-age=31536000, immutable`.
- Versión de Aurora: las menores se aplican solas en la ventana de mantenimiento (Terraform ignora ese
  cambio); para una mayor, cambiar `aurora_engine_version` y quitar `ignore_changes` en `database.tf`.

## Estado remoto

El estado está en el bucket `clothes-tfstate-869839986544` (us-east-2), clave
`clothes/terraform.tfstate`: privado (sin acceso público, dueño del bucket), versionado (las versiones
viejas se borran a los 90 días, quedan siempre las 20 últimas), cifrado (SSE-S3) y solo HTTPS. Se creó
a mano, fuera de Terraform, y el bloqueo usa `use_lockfile` (sin DynamoDB). `terraform init` lo usa
solo; para volver a una versión anterior del estado, restaurarla desde las versiones del objeto.

## CI/CD con GitHub Actions

`.github/workflows/ci-cd.yml`:

- **PR a `main`:** versión, typecheck y pruebas del backend y del frontend, `bun test` de `infra` y
  `terraform fmt -check`, `validate` y `test` (sin backend ni credenciales de AWS).
- **Push a `main` (el merge):** los mismos checks; luego `AUTO_APPROVE=1 infra/deploy.sh` en el
  environment `production` y al final la release con su etiqueta y notas generadas.
- **Versión:** la rama `release/X.Y.Z` (o `release/vX.Y.Z`) publica `vX.Y.Z`; debe ser mayor que la
  última y no existir (la PR falla si no). Otra rama sube el parche de la última etiqueta.
- **AWS:** sin access keys. El job asume el rol `clothes-github-deploy` por OIDC; su política de
  confianza solo acepta `repo:Juan-Devgo/Clothes-Sistema-Gestion:environment:production`, y el
  environment solo acepta despliegues desde `main`.
- **Variables:** el environment `production` tiene las mismas `TF_VAR_*` que `infra/.env`. Los correos
  y las IP (`allowed_ips`, `admin_email`, `ses_identity`, `smtp_from`) son secretos porque el
  repositorio es público; el workflow además los oculta del registro. Las demás (`domain_names`,
  `db_password_version`, `create_test_resources`, `AWS_ROLE_ARN`, `AWS_REGION`) son variables. Al
  cambiar `infra/.env` hay que cambiar también el environment: lo que falte allí, el apply lo quita
  o lo vuelve a su valor por defecto (p. ej. sin `domain_names` se pierde el dominio).
- **`main` protegida:** solo por PR, con los checks `Version`, `Backend`, `Frontend` e `Infra` en verde.

## Cambiar las IP permitidas

Editar `TF_VAR_allowed_ips` y `infra/deploy.sh apply` (o `terraform apply`): se publica una versión nueva
de la CloudFront Function en uno o dos minutos. Acepta IP exactas y rangos CIDR, IPv4 e IPv6.

- **IPv6:** con `enable_ipv6 = false` (por defecto) CloudFront solo atiende por IPv4 y basta la IPv4
  propia. Con `true`, un navegador con IPv6 entra por IPv6: hay que agregar el prefijo propio (suele ser
  un `/56` o `/64` que el proveedor puede cambiar) o recibirá 403.
- Una IP residencial suele cambiar: si de pronto todo da 403, revisar la IP actual.

## Dominio propio

Con `TF_VAR_domain_names='["www.example.com"]'` la distribución responde también en esos dominios, con
un certificado de ACM en `us-east-1` (gratis) validado por DNS. El DNS es externo, así que dos CNAME se
crean a mano:

1. `infra/deploy.sh apply`: crea el certificado y **espera** su validación (hasta 2 h). Mientras
   espera, crear el CNAME de validación; sale en
   `aws acm describe-certificate --region us-east-1 --certificate-arn <arn> --query 'Certificate.DomainValidationOptions[].ResourceRecord'`
   (y después en `terraform output acm_validation_records`). Dejarlo creado: ACM lo usa para renovar.
2. Al terminar, crear el CNAME de cada dominio hacia CloudFront: `terraform output domain_cname_records`.

La raíz del dominio (`example.com`) no admite CNAME: hace falta un DNS con ALIAS (p. ej. Route 53) o
una redirección web del proveedor hacia `www`. El filtro de IP aplica igual en todos los dominios.

## Costos (aproximados)

- **Aurora Serverless v2** con mínimo 0 ACU: tras `aurora_seconds_until_auto_pause` (20 min) sin
  conexiones se pausa y no cobra cómputo, solo almacenamiento (y copias por encima del tamaño de la
  base). La primera petición tras la pausa la despierta: unos **15 s** (30 s o más tras un día pausada).
  La función reintenta mientras despierta; el primer clic del día puede tardar.
- **Lambda, CloudFront, S3:** para un solo usuario caben en la capa gratuita o cuestan centavos
  (Lambda: 1 M de peticiones/mes; CloudFront: 1 TB y 10 M de peticiones/mes; CloudFront Functions:
  2 M/mes).
- **Secrets Manager:** ~0,40 USD/mes por el secreto de la base. **CloudWatch:** registros 14 días.
- Sin NAT Gateway, sin VPC para la función y sin IP públicas: nada cobra por hora salvo Aurora despierta.

## Destruir

```bash
infra/deploy.sh destroy                  # conserva los buckets con contenido (falla al borrarlos)
FORCE_DESTROY=1 infra/deploy.sh destroy  # borra también fotos y registros
```

Primero aplica `deletion_protection = false` (y `force_destroy = true` con `FORCE_DESTROY=1`) y luego
`terraform destroy`; Terraform pide confirmar las dos veces. Con `skip_final_snapshot = false` queda la
copia final `<app_name>-final` de la base (se cobra su almacenamiento; borrarla en la consola de RDS, y
también antes de volver a destruir: el nombre no puede repetirse). El secreto de la base queda 7 días
en espera de borrado. Los permisos públicos de la URL de la función los agrega AWS y se van con la
función.

## Seguridad

- **El estado de Terraform tiene secretos:** el secreto de origen (`ORIGIN_VERIFY_SECRET`), la clave y
  el usuario SMTP de SES, y las variables de la función. La clave de la base no (es efímera y de solo
  escritura). Por eso vive en S3 (ver «Estado remoto»), nunca en el repositorio.
- **Secreto de origen:** la URL de la función es pública; sin la cabecera `x-origin-verify` responde 403
  (también `/health`), así que no se salta el filtro de IP. Para rotarlo, subir
  `TF_VAR_origin_verify_secret_version` y aplicar: CloudFront y la función cambian en el mismo apply,
  pero no a la vez, y durante uno o dos minutos la API puede responder 403.
- **Clave de la base:** subir `TF_VAR_db_password_version` y aplicar cambia la clave en la base y en el
  secreto a la vez.
- **Correo:** el usuario IAM de SES solo puede `ses:SendRawEmail` con remitente `smtp_from`. Para rotar
  su clave: `terraform -chdir=infra apply -replace=aws_iam_access_key.ses_smtp`.
- Buckets privados, cifrados (SSE-S3), solo HTTPS y con registro de accesos en el bucket de registros
  (que se borran a los `access_log_retention_days`). El frontend solo lo lee esta distribución (OAC).
- La base no admite conexiones de red (grupo de seguridad sin reglas); solo la Data API con IAM.

## Recursos de pruebas

Con `TF_VAR_create_test_resources=true` se crean, aparte de producción, un clúster Aurora
`<app_name>-test-db` (base `<app_name>_test`, máx. 1 ACU, se pausa igual) y un bucket `<app_name>-test-…`
para las pruebas de integración del backend. No tienen protecciones: sin protección contra borrado,
sin copia final, el secreto se borra en el acto y el bucket se vacía al destruir (sus objetos además
expiran en 1 día). Sus valores para `clothes-backend/.env`:

```bash
terraform -chdir=infra output -raw test_aurora_cluster_arn   # AURORA_TEST_RESOURCE_ARN
terraform -chdir=infra output -raw test_aurora_secret_arn    # AURORA_TEST_SECRET_ARN
terraform -chdir=infra output -raw test_aurora_database      # AURORA_TEST_DATABASE
terraform -chdir=infra output -raw test_bucket               # S3_TEST_BUCKET
```

Para quitarlos sin tocar producción: `create_test_resources=false` y `infra/deploy.sh apply`. Cuestan
casi nada pausados (almacenamiento y ~0,40 USD/mes del secreto).

## Pruebas (sin AWS)

```bash
cd infra && bun test        # CloudFront Function: CIDR IPv4/IPv6, 403, reescritura de la SPA
tf() { docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD:/infra" -w /infra hashicorp/terraform:1.17.3 "$@"; }
tf init -backend=false && tf validate && tf fmt -check -recursive
tf test                     # plan y apply completos contra un AWS simulado (mock_provider)
docker run --rm -v "$PWD:/mnt" koalaman/shellcheck:stable -o all deploy.sh
```
