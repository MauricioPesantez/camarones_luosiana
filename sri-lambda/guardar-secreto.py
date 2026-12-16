import argparse
import base64
import getpass
import json
import os
import subprocess
import sys
import tempfile
import warnings
from pathlib import Path


def pedir_oculto(etiqueta):
    if sys.platform == "darwin":
        dialogo = (
            f'text returned of (display dialog "{etiqueta}" default answer "" '
            'with hidden answer buttons {"Cancelar", "Aceptar"} default button "Aceptar")'
        )
        resultado = subprocess.run(
            ["osascript", "-e", dialogo], capture_output=True, text=True, check=True
        )
        return resultado.stdout.removesuffix("\n")
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        return getpass.getpass(etiqueta + ": ")


def main():
    parser = argparse.ArgumentParser(description="Guarda el secreto de facturación en AWS")
    parser.add_argument("ambiente", choices=("dev", "prod"))
    parser.add_argument("firma", type=Path, help="ruta del certificado .p12")
    args = parser.parse_args()
    region = os.environ.get("AWS_REGION")
    if not region:
        parser.error("configura AWS_REGION")
    if not args.firma.is_file() or args.firma.suffix.lower() != ".p12":
        parser.error("la firma debe ser un archivo .p12")

    secreto_id = f"sri-facturacion/{args.ambiente}"
    aws = ["aws", "--region", region, "--no-cli-pager", "secretsmanager"]
    estado = subprocess.run(
        [*aws, "describe-secret", "--secret-id", secreto_id, "--query", "ARN", "--output", "text"],
        capture_output=True, text=True,
    )
    if estado.returncode == 0:
        comando = ["put-secret-value", "--secret-id", secreto_id]
    elif "ResourceNotFoundException" in estado.stderr:
        comando = ["create-secret", "--name", secreto_id]
    else:
        sys.exit(estado.stderr.strip() or "No se pudo comprobar el secreto en AWS")

    try:
        gmail = input("Correo de la cuenta Gmail emisora: ").strip()
        clave_firma = pedir_oculto("Contraseña del certificado")
        clave_gmail = pedir_oculto("Contraseña de aplicación de Gmail")
        token = pedir_oculto("Token de barrido del POS (vacío si aún no está configurado)")
    except (subprocess.CalledProcessError, getpass.GetPassWarning, EOFError, KeyboardInterrupt):
        sys.exit("Se canceló la captura o no hay un canal de entrada oculto")
    if not gmail or not clave_gmail.strip():
        sys.exit("Se requiere el correo emisor y su contraseña de aplicación")

    datos = {
        "p12": base64.b64encode(args.firma.read_bytes()).decode("ascii"),
        "p12Password": clave_firma,
        "gmailUsuario": gmail,
        "gmailAppPassword": clave_gmail.replace(" ", ""),
        "posBarridoToken": token,
    }
    with tempfile.TemporaryDirectory(prefix="sri-secreto-") as directorio:
        archivo = Path(directorio) / "secreto.json"
        archivo.write_text(json.dumps(datos), encoding="utf-8")
        subprocess.run(
            [*aws, *comando, "--secret-string", f"file://{archivo}", "--query", "ARN", "--output", "text"],
            stdout=subprocess.DEVNULL, check=True,
        )
    print(f"Secreto guardado en {secreto_id}.")


if __name__ == "__main__":
    main()
