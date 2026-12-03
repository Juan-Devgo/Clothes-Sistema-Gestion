#!/usr/bin/env bash
# Despliegue en AWS (ver infra/README.md). Usa las credenciales de AWS del
# entorno (AWS_PROFILE, SSO…) y las variables TF_VAR_* de infra/.env o del entorno.
#
#   infra/deploy.sh            todo: compila, aplica Terraform, sube el frontend y migra
#   infra/deploy.sh apply      compila la función y aplica Terraform
#   infra/deploy.sh frontend   compila y sube el frontend, invalida la caché de CloudFront
#   infra/deploy.sh migrate    aplica las migraciones pendientes (invoca la función)
#   infra/deploy.sh destroy    quita la protección de la base y destruye todo (pide confirmación)
#
# AUTO_APPROVE=1 aplica sin preguntar. FORCE_DESTROY=1 con destroy borra también
# el contenido de los buckets (fotos incluidas).
set -euo pipefail

INFRA_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly INFRA_DIR
readonly ROOT_DIR="${INFRA_DIR}/.."
readonly BACKEND_DIR="${ROOT_DIR}/clothes-backend"
readonly FRONTEND_DIR="${ROOT_DIR}/clothes-frontend"
readonly FRONTEND_DIST="${FRONTEND_DIR}/dist"
readonly LAMBDA_ZIP="${BACKEND_DIR}/dist/lambda/clothes-backend-lambda-arm64.zip"
readonly REQUIRED_VARS=(TF_VAR_allowed_ips TF_VAR_admin_email TF_VAR_ses_identity TF_VAR_smtp_from)

log() {
  printf '\n==> %s\n' "$*" >&2
}

die() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

load_env() {
  local env_file="${INFRA_DIR}/.env"
  if [[ -f "${env_file}" ]]; then
    set -a
    # shellcheck source=/dev/null
    source "${env_file}"
    set +a
  fi
  # TF_VAR_x= vacía (como en .env.example) cuenta como no definida: Terraform la rechazaría
  local name
  for name in $(compgen -e); do
    if [[ "${name}" == TF_VAR_* && -z "${!name}" ]]; then
      unset "${name}"
    fi
  done
  return 0
}

require_commands() {
  local cmd
  for cmd in "$@"; do
    command -v "${cmd}" >/dev/null 2>&1 || die "Falta el comando ${cmd} (ver infra/README.md)."
  done
  return 0
}

# Con terraform.tfvars las variables pueden venir de ahí
require_vars() {
  [[ -f "${INFRA_DIR}/terraform.tfvars" ]] && return 0
  local name missing=()
  for name in "${REQUIRED_VARS[@]}"; do
    [[ -n "${!name:-}" ]] || missing+=("${name}")
  done
  if ((${#missing[@]} > 0)); then
    die "Faltan variables: ${missing[*]}. Copie infra/.env.example a infra/.env y complételo."
  fi
  return 0
}

tf() {
  terraform -chdir="${INFRA_DIR}" "$@"
}

tf_output() {
  tf output -raw "$1"
}

approve_flag() {
  if [[ "${AUTO_APPROVE:-0}" == "1" ]]; then
    printf '%s' '-auto-approve'
  fi
  return 0
}

aws_cli() {
  local region
  region="$(tf_output aws_region)"
  aws --region "${region}" "$@"
}

build_backend() {
  log "Compilando la función (clothes-backend)"
  (cd "${BACKEND_DIR}" && bun install --frozen-lockfile && bun run build:lambda)
  [[ -f "${LAMBDA_ZIP}" ]] || die "No se generó ${LAMBDA_ZIP}."
  return 0
}

build_frontend() {
  log "Compilando el frontend (rutas absolutas para la SPA)"
  (cd "${FRONTEND_DIR}" && bun install --frozen-lockfile &&
    bun run build.ts --outdir=dist --public-path=/ --sourcemap=none)
  [[ -f "${FRONTEND_DIST}/index.html" ]] || die "No se generó ${FRONTEND_DIST}/index.html."
  return 0
}

terraform_apply() {
  log "Aplicando Terraform"
  local approve
  approve="$(approve_flag)"
  tf init -input=false
  tf apply -var "lambda_zip_path=${LAMBDA_ZIP}" ${approve:+"${approve}"}
}

# Primero los archivos con hash (inmutables), luego index.html (sin caché) y al
# final se borra lo viejo: una pestaña abierta con el index anterior sigue cargando
sync_frontend() {
  local bucket target
  bucket="$(tf_output frontend_bucket)"
  target="s3://${bucket}/"
  log "Subiendo el frontend a ${target}"
  aws_cli s3 sync "${FRONTEND_DIST}/" "${target}" --exclude index.html \
    --cache-control 'public, max-age=31536000, immutable' --only-show-errors
  aws_cli s3 cp "${FRONTEND_DIST}/index.html" "${target}index.html" \
    --cache-control 'no-cache' --content-type 'text/html; charset=utf-8' --only-show-errors
  aws_cli s3 sync "${FRONTEND_DIST}/" "${target}" --exclude index.html --delete \
    --cache-control 'public, max-age=31536000, immutable' --only-show-errors
  return 0
}

invalidate_cdn() {
  local distribution invalidation
  distribution="$(tf_output cloudfront_distribution_id)"
  log "Invalidando la caché de CloudFront (${distribution})"
  invalidation="$(aws_cli cloudfront create-invalidation --distribution-id "${distribution}" \
    --paths '/*' --query 'Invalidation.Id' --output text)"
  printf 'Invalidación %s en curso.\n' "${invalidation}" >&2
  return 0
}

# Si la base estaba pausada tarda ~15 s en despertar; si se agota el tiempo, repetir
migrate() {
  local function_name result error
  function_name="$(tf_output lambda_function_name)"
  result="$(mktemp)"
  log "Migrando la base (${function_name})"
  error="$(aws_cli lambda invoke --function-name "${function_name}" \
    --cli-binary-format raw-in-base64-out --payload '{"action":"migrate"}' \
    --cli-read-timeout 120 --query 'FunctionError' --output text "${result}")"
  cat "${result}" >&2
  printf '\n' >&2
  rm -f "${result}"
  if [[ "${error}" != "None" ]]; then
    local log_group
    log_group="$(tf_output lambda_log_group)"
    die "La migración falló (${error}). Ver los registros en CloudWatch: ${log_group}."
  fi
  return 0
}

destroy() {
  log "Destruyendo todo lo creado por Terraform"
  [[ -f "${LAMBDA_ZIP}" ]] || build_backend
  export TF_VAR_deletion_protection=false
  if [[ "${FORCE_DESTROY:-0}" == "1" ]]; then
    export TF_VAR_force_destroy=true
  fi
  tf init -input=false
  # Primero se guarda la protección desactivada (y force_destroy); luego se destruye
  tf apply -var "lambda_zip_path=${LAMBDA_ZIP}"
  tf destroy -var "lambda_zip_path=${LAMBDA_ZIP}"
}

main() {
  local command="${1:-all}" url
  load_env
  case "${command}" in
    all)
      require_commands bun terraform aws
      require_vars
      build_backend
      build_frontend
      terraform_apply
      sync_frontend
      invalidate_cdn
      migrate
      url="$(tf_output cloudfront_url)"
      printf '\nListo: %s\n' "${url}"
      ;;
    apply)
      require_commands bun terraform
      require_vars
      build_backend
      terraform_apply
      ;;
    frontend)
      require_commands bun terraform aws
      build_frontend
      sync_frontend
      invalidate_cdn
      ;;
    migrate)
      require_commands terraform aws
      migrate
      ;;
    destroy)
      require_commands bun terraform
      require_vars
      destroy
      ;;
    *)
      die "Comando desconocido: ${command}. Use all, apply, frontend, migrate o destroy."
      ;;
  esac
}

main "$@"
