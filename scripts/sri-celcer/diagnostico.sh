#!/bin/bash
# Diagnóstico de la contraseña del .p12. Pide la contraseña una vez y prueba
# varias hipótesis. Nunca imprime la contraseña: solo SI/NO por prueba.
set -u
pedir_clave() { osascript -e 'text returned of (display dialog "Contraseña de la firma (.p12):" default answer "" with hidden answer buttons {"Cancelar", "Aceptar"} default button "Aceptar" with title "Firma electrónica")' 2>/dev/null; }
P12="${1:-$HOME/Documents/firma.p12}"
[ -f "$P12" ] || { echo "No existe $P12"; exit 1; }
P="$(pedir_clave)" || { echo "Cancelado"; exit 1; }
export P

echo "Archivo: $P12"
echo "--- Sobre lo escrito (sin mostrarlo) ---"
[[ "$P" =~ ^[[:space:]] || "$P" =~ [[:space:]]$ ]] && echo "Tiene espacios al inicio o al final: SI" || echo "Tiene espacios al inicio o al final: NO"
LC_ALL=C; [[ "$P" =~ [^\ -~] ]] && NOASCII=SI || NOASCII=NO; unset LC_ALL
echo "Tiene caracteres especiales (ñ, tildes, ¿, °…): $NOASCII"

prueba() { # $1 descripción, resto: opciones extra de openssl; usa la variable de entorno $2
  local desc="$1" var="$2"; shift 2
  if openssl pkcs12 -in "$P12" -noout -passin "env:$var" "$@" >/dev/null 2>&1; then echo "SI  $desc"; else echo "NO  $desc"; fi
}

echo "--- Pruebas ---"
prueba "abre el archivo (verificando el MAC)" P
prueba "descifra la clave sin verificar el MAC" P -nomacver
if [ "$NOASCII" = SI ] && PL1="$(printf '%s' "$P" | iconv -f UTF-8 -t ISO-8859-1 2>/dev/null)"; then
  export PL1
  prueba "abre con la contraseña en Latin-1" PL1
  prueba "descifra en Latin-1 sin verificar el MAC" PL1 -nomacver
fi
unset P PL1
