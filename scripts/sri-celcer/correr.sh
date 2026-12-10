#!/bin/bash
# Uso: ./correr.sh            → prueba real en celcer (pide la contraseña del .p12)
#      ./correr.sh simulador  → ensayo sin tocar el SRI
set -euo pipefail
pedir_clave() { osascript -e 'text returned of (display dialog "Contraseña de la firma (.p12):" default answer "" with hidden answer buttons {"Cancelar", "Aceptar"} default button "Aceptar" with title "Firma electrónica")' 2>/dev/null; }
cd "$(dirname "$0")"
MODO="${1:-celcer}"
AQUI="$(pwd)"
MONTAJE_P12=()
if [ "$MODO" = "celcer" ]; then
  P12="$(grep '^SRI_P12_PATH=' celcer.env | cut -d= -f2-)"
  P12="${P12/#\~/$HOME}"
  [ -n "$P12" ] && [ -f "$P12" ] || { echo "Falta SRI_P12_PATH en celcer.env o el archivo no existe: '$P12'"; exit 1; }
  grep -q '^SRI_EMISOR_RUC=[0-9]\{13\}$' celcer.env || { echo "Falta SRI_EMISOR_RUC (13 dígitos) en celcer.env"; exit 1; }
  SRI_P12_PASSWORD="$(pedir_clave)" || { echo "Cancelado"; exit 1; }
  export SRI_P12_PASSWORD
  MONTAJE_P12=(-v "$P12":/secrets/firma.p12:ro -e SRI_P12_PASSWORD)
fi
docker --context desktop-linux run --rm \
  --env-file "$AQUI/celcer.env" -e MODO="$MODO" -e TZ=America/Guayaquil \
  ${MONTAJE_P12[@]+"${MONTAJE_P12[@]}"} \
  -v "$AQUI":/w -v sri-gomod:/go/pkg/mod -w /w \
  golang:1.26 go run .
