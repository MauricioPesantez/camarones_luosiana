# Facturación electrónica del SRI en AWS

La Lambda de desarrollo `sri-facturacion-dev` apunta a `celcer`. La Lambda de producción `sri-facturacion-prod` se activa en la salida a producción del plan. Ejecuta estos comandos en Bash desde la raíz del repositorio.

## 1–5. Preparar la cuenta y el emisor

1. En CloudShell, abre la región del POS y comprueba la conectividad con ambos WSDL.

   ```bash
   for host in celcer.sri.gob.ec cel.sri.gob.ec; do
     curl -fsS -o /dev/null -w "$host %{http_code}\n" \
       "https://$host/comprobantes-electronicos-ws/RecepcionComprobantesOffline?wsdl"
   done
   ```

2. En la Mac, selecciona el perfil con permiso para la cuenta de pruebas. Renueva la sesión según el método de autenticación del perfil y comprueba la identidad. El despliegue usa AWS CLI, Docker, Python 3 y `zip`. Los ejemplos de invocación usan `jq`.

   ```bash
   export AWS_PROFILE=aws-dev
   export AWS_REGION=us-east-1  # Ajustar si Amplify está en otra región.
   aws sts get-caller-identity
   ```

3. Prepara la cuenta Gmail emisora. Activa la verificación en dos pasos y genera su contraseña de aplicación. La cuenta emisora y el destinatario de pruebas se configuran por separado.
4. Confirma establecimiento y punto de emisión para el POS en cada ambiente. Para el `001-002` de `celcer`, los secuenciales 1 a 6 ya constan usados. Anota también los de las pruebas posteriores para inicializar el contador del POS por encima del último utilizado.
5. Antes de habilitar producción, confirma con el responsable tributario que el RUC conserva la categoría Negocio Popular RIMPE y que corresponde la tarifa configurada.

El 15 de diciembre de 2026 el dueño confirmó que el Facturador en línea del SRI emite con el punto `001-001`, así que el POS usa `001-002` también en producción. Confirmó además que las ventas de 2026 no superan el tope de USD 20.000 del régimen.

## 6–7. Guardar el secreto y desplegar dev

Completa `sri-lambda/dev.env` con los datos del emisor. El archivo emplea `CLAVE=valor` sin comillas. La lista inicial permite `ember.deleg@gmail.com`. Deja `POS_URL` vacía hasta tener el endpoint de barrido en el POS de pruebas.

```bash
cp -n sri-lambda/dev.env.example sri-lambda/dev.env
python3 sri-lambda/guardar-secreto.py dev "$HOME/Documents/firma.p12"
./sri-lambda/desplegar.sh dev
```

El programa solicita las contraseñas en ventanas ocultas de macOS o mediante la terminal sin eco. Guarda `p12`, `p12Password`, `gmailUsuario`, `gmailAppPassword` y `posBarridoToken` en Secrets Manager. La ruta temporal que recibe AWS CLI se elimina al finalizar. Completa el token cuando el POS desplegado lo necesite y usa el mismo valor en `FACTURAS_BARRIDO_TOKEN`.

`desplegar.sh` compila el código vendorizado para Linux arm64 y empaqueta `bootstrap`. Si la función existe, actualiza su código y vuelve a aplicar el entorno completo del archivo local. El rol de ejecución se limita a los logs de esa función y a leer el secreto de su ambiente.

## 8. Prueba de humo en celcer

Usa un identificador de comprador autorizado para la prueba y tres secuenciales libres en el punto confirmado. Protege los archivos que contienen datos fiscales y el XML autorizado. Los eventos del repositorio son plantillas y se completan en un directorio temporal.

```bash
umask 077
prueba_sri=$(mktemp -d)
read -r -p 'Cédula del comprador de prueba: ' cedula
read -r -p 'Nombre del comprador de prueba: ' comprador
read -r -p 'Establecimiento (3 dígitos): ' estab
read -r -p 'Punto de emisión (3 dígitos): ' pto
read -r -p 'Secuencial libre para efectivo (9 dígitos): ' sec_efectivo
read -r -p 'Secuencial libre para transferencia (9 dígitos): ' sec_transferencia
read -r -p 'Secuencial libre para cortesía (9 dígitos): ' sec_cortesia
correo=ember.deleg@gmail.com
fecha_sri=$(TZ=America/Guayaquil date +%F)

armar_evento() {
  jq --arg fecha "$fecha_sri" --arg sec "$2" --arg forma "$3" \
    --arg cedula "$cedula" --arg comprador "$comprador" --arg correo "$correo" \
    --arg estab "$estab" --arg pto "$pto" \
    '.fechaEmision = $fecha | .secuencial = $sec | .estab = $estab | .ptoEmi = $pto
     | .comprador.identificacion = $cedula | .comprador.razonSocial = $comprador
     | .comprador.correo = $correo | .pagos[0].formaPago = $forma' \
    "sri-lambda/eventos/$1.json" > "$prueba_sri/$4.json"
}
armar_evento emitir-cedula "$sec_efectivo" 01 efectivo
armar_evento emitir-cedula "$sec_transferencia" 20 transferencia
armar_evento emitir-cortesia "$sec_cortesia" 01 cortesia

for caso in efectivo transferencia cortesia; do
  aws lambda invoke --function-name sri-facturacion-dev \
    --cli-binary-format raw-in-base64-out --payload "file://$prueba_sri/$caso.json" \
    "$prueba_sri/$caso.respuesta.json" --query '[StatusCode,FunctionError]'
  jq '{estado, importeTotal, error, mensajes}' "$prueba_sri/$caso.respuesta.json"
done
```

Se espera `AUTORIZADO`, con `10.75`, `10.75` y `0.00` respectivamente. Para confirmar una recepción que quedó `EN_PROCESO`, cambia solo `accion` a `consultar` y vuelve a invocar con los mismos datos fiscales. Si la recepción quedó incierta, reintenta el evento de emisión original con la misma clave.

```bash
jq -e --arg correo "$correo" \
  'select(.estado == "AUTORIZADO" and (.xmlAutorizado | length > 0))
   | {accion:"entregar", xmlAutorizado, correo:$correo}' \
  "$prueba_sri/efectivo.respuesta.json" > "$prueba_sri/entregar.json" &&
aws lambda invoke --function-name sri-facturacion-dev \
  --cli-binary-format raw-in-base64-out --payload "file://$prueba_sri/entregar.json" \
  "$prueba_sri/entregar.respuesta.json" --query '[StatusCode,FunctionError]' &&
jq '{enviado,error}' "$prueba_sri/entregar.respuesta.json"
```

Comprueba `enviado: true` y revisa que el buzón autorizado recibió el XML y el PDF. Si Gmail rechaza la autenticación desde AWS, registra el error y detén el despliegue. Elimina el directorio temporal al terminar y conserva en el registro de pruebas únicamente fecha, punto, secuencial y resultado.

### Resultados de la prueba de humo

| Fecha en Ecuador | Caso               | Factura             |     Total | Resultado                                                                                            |
| ---------------- | ------------------ | ------------------- | --------: | ---------------------------------------------------------------------------------------------------- |
| 2026-12-13       | Efectivo           | `001-002-000000004` | USD 10,75 | Autorizada. Recepción del XML y del RIDE por correo confirmada.                                      |
| 2026-12-14       | Transferencia      | `001-002-000000005` | USD 10,75 | Autorizada. XML verificado con forma de pago `20`.                                                   |
| 2026-12-14       | Cortesía del 100 % | `001-002-000000006` |  USD 0,00 | Autorizada. XML verificado con forma de pago `01`.                                                   |
| 2026-12-14       | Cobro POS efectivo | `001-002-000000007` | USD 11,00 | Autorizada al primer intento desde el POS local. Recepción del XML y del RIDE por correo confirmada. |

### Comandos de AWS CLI usados en la prueba

Ejecuté los comandos de AWS desde la terminal de la Mac con el perfil `aws-dev`, en `us-east-1`. El secreto `sri-facturacion/dev` y el rol `sri-facturacion-dev-rol` ya estaban creados en la consola. Docker compiló el binario de Go para Linux ARM64 y `zip` empaquetó el ejecutable `bootstrap`. AWS CLI subió el paquete.

| Comando                                                                          | Cómo lo usé y por qué                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aws --version`                                                                  | Comprobé que la Mac tenía AWS CLI v2 con soporte para `aws login`.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `aws configure list-profiles`                                                    | Revisé los perfiles de la Mac para identificar el perfil de desarrollo.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `aws configure get region --profile aws-dev`                                     | Consulté la región guardada para ese perfil. Las operaciones de AWS usaron `--region us-east-1` explícitamente.                                                                                                                                                                                                                                                                                                                                                                                      |
| `aws login --profile aws-dev --region us-east-1`                                 | Inicié la autenticación en el navegador para que la CLI obtuviera credenciales temporales en `aws-dev`. [Inicio de sesión con AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html)                                                                                                                                                                                                                                                                                  |
| `aws sts get-caller-identity --query Account --output text`                      | Confirmé la cuenta autenticada antes de crear la función, emitir y reintentar el correo.                                                                                                                                                                                                                                                                                                                                                                                                             |
| `aws secretsmanager describe-secret --secret-id sri-facturacion/dev`             | Comprobé que el secreto existía y consulté cuándo cambió. El comando devuelve metadatos del secreto. [Referencia de AWS CLI](https://docs.aws.amazon.com/cli/latest/reference/secretsmanager/describe-secret.html)                                                                                                                                                                                                                                                                                   |
| `aws iam get-role --role-name sri-facturacion-dev-rol`                           | Consulté el ARN del rol existente y verifiqué que su política de confianza permitía a `lambda.amazonaws.com` asumirlo. Usé ese rol al crear la función.                                                                                                                                                                                                                                                                                                                                              |
| `aws iam list-role-policies --role-name sri-facturacion-dev-rol`                 | Comprobé que el rol tenía la política en línea `sri-facturacion-dev-permisos`. La prueba de arranque confirmó el acceso efectivo al secreto.                                                                                                                                                                                                                                                                                                                                                         |
| `aws lambda get-function-configuration --function-name sri-facturacion-dev`      | Comprobé si la función existía. Tras crearla, verifiqué su estado, runtime, arquitectura, ambiente `pruebas`, secreto y correo permitido. Al rotar la credencial también consulté `RevisionId`.                                                                                                                                                                                                                                                                                                      |
| `aws lambda create-function --function-name sri-facturacion-dev …`               | Creé la función con `--runtime provided.al2023`, `--architectures arm64`, `--handler bootstrap`, `--timeout 60`, `--memory-size 256` y el ARN del rol. Pasé las variables en un archivo JSON con `--environment file://…` y subí el ZIP del binario con `--zip-file fileb://…`.                                                                                                                                                                                                                      |
| `aws lambda wait function-active-v2 --function-name sri-facturacion-dev`         | Esperé a que la función estuviera activa antes de invocarla por primera vez.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `aws lambda invoke --function-name sri-facturacion-dev …`                        | Hice tres tipos de invocación. Primero mandé `{"accion":"emitir"}` incompleto y obtuve un error de validación esperado, lo que comprobó el arranque y la carga del certificado. Después usé `emitir.json` para que `celcer` autorizara la factura de efectivo. Por último, usé `entregar.json` con el XML autorizado y el correo permitido. Los reintentos repitieron `entregar` para la misma factura. [Referencia de AWS CLI](https://docs.aws.amazon.com/cli/latest/reference/lambda/invoke.html) |
| `aws secretsmanager list-secret-version-ids --secret-id sri-facturacion/dev`     | Filtré por `AWSCURRENT` para comprobar que la versión activa se había creado después de actualizar la contraseña de aplicación en la consola. Consulté la fecha de versión. [Referencia de AWS CLI](https://docs.aws.amazon.com/cli/latest/reference/secretsmanager/list-secret-version-ids.html)                                                                                                                                                                                                    |
| `aws lambda update-function-configuration --function-name sri-facturacion-dev …` | Cambié la descripción para renovar las instancias que tenían el secreto anterior en memoria. Pasé `--revision-id` con la revisión consultada para que AWS rechazara el cambio si alguien había actualizado la función entretanto. [Referencia de AWS CLI](https://docs.aws.amazon.com/cli/latest/reference/lambda/update-function-configuration.html)                                                                                                                                                |
| `aws lambda wait function-updated --function-name sri-facturacion-dev`           | Esperé a que AWS terminara de aplicar la configuración antes de reintentar el correo con la credencial vigente. [Referencia de AWS CLI](https://docs.aws.amazon.com/cli/latest/reference/lambda/wait/function-updated.html)                                                                                                                                                                                                                                                                          |
| `aws logs filter-log-events --log-group-name /aws/lambda/sri-facturacion-dev …`  | Durante el diagnóstico del error SMTP `535`, busqué registros `REPORT` de esa ventana de tiempo. `Init Duration` confirmó que un intento fallido ya había usado un arranque en frío.                                                                                                                                                                                                                                                                                                                 |

El despliegue del primer ZIP ejecutó `create-function`. Para próximos despliegues, `sri-lambda/desplegar.sh` tiene una ruta para funciones existentes que ejecuta `aws lambda update-function-code` para subir el ZIP nuevo y después `aws lambda update-function-configuration` para aplicar las variables.

Ejemplo de la invocación de entrega. Ejecutarla envía el XML y el PDF al destinatario del evento. Usa el archivo `entregar.json` preparado con el XML autorizado de la prueba correspondiente.

```bash
aws --profile aws-dev --region us-east-1 --no-cli-pager lambda invoke \
  --function-name sri-facturacion-dev \
  --cli-binary-format raw-in-base64-out \
  --payload file://entregar.json --cli-read-timeout 75 \
  --query '{StatusCode:StatusCode,FunctionError:FunctionError}' \
  entregar.respuesta.json
jq '{enviado,error}' entregar.respuesta.json
```

`--payload file://…` toma el evento del archivo local. `--cli-binary-format raw-in-base64-out` permite pasarlo como JSON. `--cli-read-timeout 75` dio a la CLI margen sobre los 60 segundos configurados en la función. `--query` muestra los campos de la invocación de AWS y el último argumento guarda aparte la respuesta de la aplicación. Para confirmar la emisión revisé `estado: AUTORIZADO` en esa respuesta. Para confirmar el envío revisé `enviado: true` y el usuario comprobó que los dos adjuntos llegaron al buzón. Un `StatusCode: 200` puede acompañar un error de la función o un error devuelto por la aplicación. [Referencia de AWS CLI](https://docs.aws.amazon.com/cli/latest/reference/lambda/invoke.html)

## 9. Conectar el POS de pruebas

Este paso requiere que el POS tenga la ruta `POST /api/facturas/barrido` y la integración de invocación. Obtén el ARN de la función y prepara la política para el rol SSR de la rama de pruebas. El rol debe confiar en `amplify.amazonaws.com`. El permiso para la prueba local puede asignarse al rol que usa el perfil de desarrollo.

```bash
funcion=sri-facturacion-dev
arn_funcion=$(aws lambda get-function-configuration --function-name "$funcion" \
  --query FunctionArn --output text)
politica=$(jq -nc --arg arn "$arn_funcion" \
  '{Version:"2012-10-17",Statement:[{Effect:"Allow",Action:"lambda:InvokeFunction",Resource:$arn}]}')
read -r -p 'Nombre del rol SSR de la rama de pruebas: ' rol_ssr
aws iam put-role-policy --role-name "$rol_ssr" --policy-name invocar-facturacion-dev \
  --policy-document "$politica"
arn_ssr=$(aws iam get-role --role-name "$rol_ssr" --query Role.Arn --output text)
read -r -p 'App ID de Amplify: ' amplify_app
read -r -p 'Rama de pruebas en Amplify: ' amplify_rama
aws amplify update-branch --app-id "$amplify_app" --branch-name "$amplify_rama" \
  --compute-role-arn "$arn_ssr" --query branch.branchName
```

Después de aplicar las migraciones y antes de habilitar la facturación, inicializa el contador en la base del POS del ambiente correspondiente. Confirma el mayor secuencial ya utilizado para ese establecimiento y punto de emisión, incluidas las facturas emitidas fuera del POS. Para `celcer` en `001-002`, el mayor secuencial registrado en este manual es 7. Si sigue vigente, ejecuta este SQL en la base de pruebas del POS. La primera reserva será 8 si el contador queda en 7.

```sql
INSERT INTO "SecuencialFactura" ("ambiente", "estab", "ptoEmi", "ultimo", "updatedAt")
VALUES ('pruebas', '001', '002', 7, CURRENT_TIMESTAMP)
ON CONFLICT ("ambiente", "estab", "ptoEmi") DO UPDATE
SET "ultimo" = GREATEST("SecuencialFactura"."ultimo", EXCLUDED."ultimo"),
    "updatedAt" = CURRENT_TIMESTAMP
RETURNING "ambiente", "estab", "ptoEmi", "ultimo";
```

Para producción, usa la base del POS de producción, el ambiente `produccion` y el punto de emisión y secuencial confirmados para ese ambiente.

Configura en la rama de pruebas `FACTURACION_ENABLED=true`, `SRI_LAMBDA_NOMBRE=sri-facturacion-dev`, `SRI_AMBIENTE=pruebas`, `SRI_ESTAB`, `SRI_PTO_EMI`, `SRI_AWS_REGION` y `FACTURAS_BARRIDO_TOKEN`.

Agrega `POS_URL` con el origen HTTPS de la rama dev en `dev.env`, aplica el entorno con `desplegar.sh dev` y configura Scheduler. Crea un rol dedicado por ambiente con confianza para `scheduler.amazonaws.com` y permiso únicamente sobre su función.

```bash
rol_scheduler="$funcion-scheduler"
aws iam create-role --role-name "$rol_scheduler" --assume-role-policy-document \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"scheduler.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
  --query Role.Arn --output text
aws iam put-role-policy --role-name "$rol_scheduler" --policy-name invocar-barrido \
  --policy-document "$politica"
arn_scheduler=$(aws iam get-role --role-name "$rol_scheduler" --query Role.Arn --output text)
destino=$(jq -nc --arg funcion "$arn_funcion" --arg rol "$arn_scheduler" \
  '{Arn:$funcion,RoleArn:$rol,Input:"{\"accion\":\"barrer\"}",RetryPolicy:{MaximumRetryAttempts:0}}')
aws scheduler create-schedule --name "$funcion-barrido" \
  --schedule-expression 'cron(0/30 12-21 * * ? *)' --schedule-expression-timezone America/Guayaquil \
  --flexible-time-window Mode=OFF --target "$destino"
```

El barrido corre cada 30 minutos de 12:00 a 21:30, hora de Ecuador, que es el horario del local más una pasada después del cierre. Fuera de ese horario no hay llamadas al POS ni a la base. El correo de una factura autorizada al cobrar llega en la siguiente pasada, hasta 30 minutos después. Cada pasada dura como máximo 50 segundos; si quedan facturas, siguen en la próxima.

En un entorno local entra como administrador a **Facturas** y usa **Reintentar** en el comprobante. En Amplify ejecuta el recorrido completo del diseño, incluidos cobros locales y digitales, cortesía, fallos de invocación y de correo, y anulación fiscal.

### Resultados en celcer del 15 de diciembre de 2026

Se actualizó `sri-facturacion-dev` en `us-east-1` con el código de `09f3f18`. El POS corrió con una base PostgreSQL local aislada, compradores ficticios y un rango de secuenciales reservado para la prueba. Celcer autorizó los comprobantes de la tabla.

| Caso                           | Resultado                                                                                                                                                                                                                  |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cobro QR con factura           | Autorizada `001-002-810958472` por USD 10,75.                                                                                                                                                                              |
| Cobro mixto                    | Autorizada `001-002-810958473` por USD 10,75, con USD 5,75 en efectivo y USD 5,00 en transferencia.                                                                                                                        |
| Domicilio por transferencia    | Autorizada al crear la orden pagada. Comprobante `001-002-810958474` por USD 12,00, con USD 2,00 de envío excluidos.                                                                                                       |
| Domicilio por efectivo         | La factura quedó solicitada hasta el cobro. Se autorizó `001-002-810958475` por USD 12,00, con USD 2,00 de envío excluidos.                                                                                                |
| Línea `Factura` inválida       | El webhook local rechazó la cédula inválida y dejó la entrada en `INVALIDA`, sin crear una orden.                                                                                                                          |
| Cortesía y descuento del 100 % | Autorizada `001-002-810958476` por USD 0,00. Las líneas conservaron el precio de carta y el descuento completo.                                                                                                            |
| Invocación denegada y barrido  | Una respuesta HTTP 403 simulada en el POS dejó el cobro registrado y la factura en `PENDIENTE`. El barrido autorizado contra la Lambda dev completó `001-002-810958471` con el mismo secuencial.                           |
| Correo fallido y reenvío       | Tras simular un fallo transitorio, **Reenviar correo** invocó la Lambda dev y Gmail aceptó el mensaje con los adjuntos de `001-002-810958471` para `ember.deleg@gmail.com` y el usuario confirmó su recepción en el buzón. |
| Edición y anulación            | El descuento posterior a la autorización devolvió 409. Al anular la orden de `001-002-810958472`, el POS mostró **Pendiente de anulación fiscal** y bloqueó el reenvío.                                                    |
| XML y RIDE                     | La acción `ride` generó un PDF de una página a partir del XML autorizado de `001-002-000000004`. La API del admin también devolvió el XML intacto y un PDF válido para `001-002-810958471`.                                |

La lista de correos de dev mantiene `ember.deleg@gmail.com` para estas pruebas. Los fallos se simularon solo en el POS local. Las recuperaciones se ejecutaron con la Lambda desplegada y los permisos vigentes.

### Rama develop de Amplify, 15 de diciembre de 2026

La rama `develop` de la app `d2nhhm79hxgyub` quedó conectada a `sri-facturacion-dev`. El build automático de la rama sigue apagado y se despliega con `aws amplify start-job --job-type RELEASE`.

| Pieza                | Configuración                                                                                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rol SSR              | `pos-develop-facturacion-ssr`. Confía en `amplify.amazonaws.com` con `aws:SourceAccount` y su política `invocar-facturacion-dev` solo invoca `sri-facturacion-dev`.     |
| Variables de la rama | `FACTURACION_ENABLED=true`, `SRI_AMBIENTE=pruebas`, `SRI_ESTAB=001`, `SRI_PTO_EMI=002`, `SRI_LAMBDA_NOMBRE=sri-facturacion-dev`, `SRI_AWS_REGION=us-east-1` y el token. |
| Lambda               | `POS_URL=https://develop.d2nhhm79hxgyub.amplifyapp.com`.                                                                                                                |
| Contador             | `pruebas 001-002` sembrado en 7 en la base de develop.                                                                                                                  |
| Scheduler            | `sri-facturacion-dev-barrido` con el rol `sri-facturacion-dev-scheduler`, que también lleva la condición `aws:SourceAccount`.                                           |

`update-branch --environment-variables` reemplaza el mapa completo, así que las variables nuevas se fusionaron con `jq` sobre las existentes. La rama `main` no se modificó.

Dos cobros reales en develop autorizaron `001-002-000000008` por USD 12,50 y `001-002-000000009` por USD 11,00, ambos al primer intento. El correo de la 8 se rechazó porque la dirección no estaba en `CORREOS_PERMITIDOS`. El de la 9 falló con `535 Username and Password not accepted`: al guardar el secreto se escribió la contraseña del certificado en el campo de Gmail. Se copiaron `gmailUsuario` y `gmailAppPassword` de la versión `AWSPREVIOUS` del secreto, se renovaron las instancias de la Lambda y **Reenviar correo** entregó la 9. El barrido no reintenta los fallos marcados «Revisión requerida»; esos se reenvían desde el admin.

## 10–12. Producción y rotación

Cuando se apruebe la salida a producción, prepara `prod.env` con `SRI_AMBIENTE=produccion`, `SRI_SECRETO=sri-facturacion/prod` y los datos confirmados. Guarda un secreto propio, usa `./sri-lambda/desplegar.sh prod` y aplica el procedimiento de IAM y Scheduler exclusivamente a la función y rama de producción. Activa `FACTURACION_ENABLED` y verifica la primera factura real de una venta de monto bajo en el portal del SRI y en su correo.

Renueva el certificado antes del 28 de febrero de 2027. Primero comprueba la firma nueva en dev. Al rotar el certificado o la contraseña de Gmail, el programa de secretos reemplaza el JSON completo. Vuelve a introducir los valores que deban conservarse, incluido el token de barrido. Actualiza luego la configuración de la función para renovar sus instancias, espera a que termine el cambio y prueba una nueva invocación.

```bash
python3 sri-lambda/guardar-secreto.py dev "$HOME/Documents/firma-renovada.p12"
funcion=sri-facturacion-dev
aws lambda update-function-configuration --function-name "$funcion" \
  --description "Facturación SRI. Secreto actualizado $(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --query LastUpdateStatus --output text
aws lambda wait function-updated --function-name "$funcion"
```

Repite la rotación en producción tras verificar dev.
