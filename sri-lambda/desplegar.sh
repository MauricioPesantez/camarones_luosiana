#!/usr/bin/env bash
set -euo pipefail

ambiente=${1:-}
if [[ $# != 1 || ( $ambiente != dev && $ambiente != prod ) ]]; then
  printf 'Uso: %s <dev|prod>\n' "$0" >&2
  exit 2
fi
: "${AWS_REGION:?Configura AWS_REGION con la región de la Lambda}"

modulo=$(cd -- "$(dirname -- "$0")" && pwd)
nombre="sri-facturacion-$ambiente"
rol="$nombre-rol"
secreto="sri-facturacion/$ambiente"
temporal=$(mktemp -d)
trap 'rm -rf -- "$temporal"' EXIT

aws_region() { aws --region "$AWS_REGION" --no-cli-pager "$@"; }

python3 - "$modulo/$ambiente.env" "$ambiente" "$secreto" >"$temporal/entorno.json" <<'PY'
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

ruta, ambiente, secreto = sys.argv[1:]
requeridas = {
    "SRI_AMBIENTE", "SRI_SECRETO", "SRI_EMISOR_RUC", "SRI_EMISOR_RAZON_SOCIAL",
    "SRI_EMISOR_DIR_MATRIZ", "SRI_EMISOR_DIR_ESTABLECIMIENTO",
    "SRI_EMISOR_CONTRIBUYENTE_RIMPE", "SRI_EMISOR_OBLIGADO_CONTABILIDAD",
}
permitidas = requeridas | {"POS_URL", "CORREOS_PERMITIDOS", "SRI_EMISOR_NOMBRE_COMERCIAL"}
if not Path(ruta).is_file():
    sys.exit(f"Falta configurar {ruta}")
variables = {}
for numero, linea in enumerate(Path(ruta).read_text(encoding="utf-8").splitlines(), 1):
    linea = linea.strip()
    if not linea or linea.startswith("#"):
        continue
    clave, separador, valor = linea.partition("=")
    if not separador or clave not in permitidas or clave in variables:
        sys.exit(f"Variable desconocida, duplicada o inválida en {ruta}, línea {numero}")
    variables[clave] = valor
faltantes = sorted(clave for clave in requeridas if not variables.get(clave))
if faltantes:
    sys.exit(f"Faltan variables en {ruta}: {', '.join(faltantes)}")
esperado = "pruebas" if ambiente == "dev" else "produccion"
if variables["SRI_AMBIENTE"] != esperado or variables["SRI_SECRETO"] != secreto:
    sys.exit("El ambiente SRI y el secreto deben corresponder a la función solicitada")
if ambiente == "dev" and not any(correo.strip() for correo in variables.get("CORREOS_PERMITIDOS", "").split(",")):
    sys.exit("CORREOS_PERMITIDOS es obligatoria en dev")
if variables.get("POS_URL"):
    pos = urlsplit(variables["POS_URL"])
    if pos.scheme != "https" or not pos.hostname or pos.username is not None or pos.query or pos.fragment:
        sys.exit("POS_URL debe ser una URL HTTPS del POS")
print(json.dumps({"Variables": variables}))
PY

identidad=$(aws_region sts get-caller-identity --query Arn --output text)
IFS=: read -r prefijo particion servicio region cuenta recurso <<<"$identidad"
if [[ $prefijo != arn || -z $particion || ! $cuenta =~ ^[0-9]{12}$ ]]; then
  printf 'No se pudo identificar la cuenta de AWS.\n' >&2
  exit 1
fi
aws_region secretsmanager describe-secret --secret-id "$secreto" --query ARN --output text >/dev/null

docker run --rm --platform linux/arm64 --network none \
  -v "$modulo:/src:ro" -v "$temporal:/out" -w /src \
  -e CGO_ENABLED=0 -e GOOS=linux -e GOARCH=arm64 \
  golang:1.26 go build -mod=vendor -tags lambda.norpc -o /out/bootstrap .
zip -qj "$temporal/function.zip" "$temporal/bootstrap"

arn_rol="arn:$particion:iam::$cuenta:role/$rol"
if rol_actual=$(aws_region lambda get-function-configuration --function-name "$nombre" --query Role --output text 2>"$temporal/error"); then
  if [[ $rol_actual != "$arn_rol" ]]; then
    printf 'La función %s existe con otro rol. Revisa la cuenta y la configuración.\n' "$nombre" >&2
    exit 1
  fi
  existe=true
elif grep -q 'ResourceNotFoundException' "$temporal/error"; then
  existe=false
else
  cat "$temporal/error" >&2
  exit 1
fi

if ! aws_region iam get-role --role-name "$rol" --query Role.Arn --output text >/dev/null 2>"$temporal/error"; then
  if ! grep -q 'NoSuchEntity' "$temporal/error"; then
    cat "$temporal/error" >&2
    exit 1
  fi
  aws_region iam create-role --role-name "$rol" --assume-role-policy-document \
    '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
    --query Role.Arn --output text >/dev/null
fi

grupo_logs="arn:$particion:logs:$AWS_REGION:$cuenta:log-group:/aws/lambda/$nombre"
cat >"$temporal/politica.json" <<EOF
{"Version":"2012-10-17","Statement":[
  {"Effect":"Allow","Action":"logs:CreateLogGroup","Resource":"$grupo_logs"},
  {"Effect":"Allow","Action":["logs:CreateLogStream","logs:PutLogEvents"],"Resource":"$grupo_logs:log-stream:*"},
  {"Effect":"Allow","Action":"secretsmanager:GetSecretValue","Resource":"arn:$particion:secretsmanager:$AWS_REGION:$cuenta:secret:$secreto-*"}
]}
EOF
aws_region iam put-role-policy --role-name "$rol" --policy-name sri-facturacion \
  --policy-document "file://$temporal/politica.json"

if $existe; then
  aws_region lambda wait function-updated --function-name "$nombre"
  aws_region lambda update-function-code --function-name "$nombre" --architectures arm64 \
    --zip-file "fileb://$temporal/function.zip" --query FunctionName --output text
  aws_region lambda wait function-updated --function-name "$nombre"
  aws_region lambda update-function-configuration --function-name "$nombre" \
    --runtime provided.al2023 --handler bootstrap --timeout 60 --memory-size 256 \
    --environment "file://$temporal/entorno.json" --query FunctionName --output text
  aws_region lambda wait function-updated --function-name "$nombre"
else
  for intento in 1 2 3 4 5; do
    if aws_region lambda create-function --function-name "$nombre" --role "$arn_rol" \
      --runtime provided.al2023 --architectures arm64 --handler bootstrap --timeout 60 --memory-size 256 \
      --environment "file://$temporal/entorno.json" --zip-file "fileb://$temporal/function.zip" \
      --query FunctionName --output text 2>"$temporal/error"; then
      break
    fi
    if [[ $intento == 5 ]] || ! grep -qi 'role.*cannot be assumed' "$temporal/error"; then
      cat "$temporal/error" >&2
      exit 1
    fi
    sleep 4
  done
  aws_region lambda wait function-active-v2 --function-name "$nombre"
fi
