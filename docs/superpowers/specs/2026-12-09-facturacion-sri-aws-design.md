# Facturación electrónica SRI desde el POS (AWS Lambda + Gmail)

Fecha: 2026-12-09. Estado: aprobado; revisado el 2026-12-09 tras la revisión del plan (ver §10).

Antecedentes: `reports/Integración facturación electrónica SRI.md` (reglas del SRI) y
`reports/Revisión sri-ecuador-go.md` en la rama `feat/sri-sdk-celcer` (SDK y prueba en celcer,
donde el 28-nov el SRI autorizó las 3 facturas de prueba).

## 1. Para qué

El local emite hoy sus facturas a mano en el Facturador en línea del SRI. Se quiere que el POS
las emita solo, en el momento del cobro, para los dos flujos de venta (local y digital), y que
el cliente las reciba por correo. El SRI exige desde enero de 2026 transmitir la factura al
generarla; emitir más tarde o por lotes expone a multas (1 a 30 RBU) y a clausura.

## 2. Objetivos, no objetivos, anti-objetivos

**Objetivos**

- Si el cliente pidió factura, esta se emite sola cuando su orden queda pagada, en cualquier flujo.
- El cliente recibe XML y RIDE (PDF) juntos por correo. La ley exige los dos.
- El XML autorizado queda guardado 7 años en Postgres.
- Un ambiente de pruebas completo (Lambda dev contra celcer) antes de tocar producción.
- El admin ve el estado de cada factura y resuelve los casos atascados.

**No objetivos (v1)**

- Facturar a consumidor final sin identificación, o sin correo (ese caso sigue en el Facturador
  en línea; imprimir el RIDE con el agente de impresión queda para después).
- Facturar a empresas (decisión del negocio, 2026-11-03).
- Notas de crédito y anulación automática en el SRI.
- Autocompletar datos de clientes frecuentes.
- Facturar consumos de empleados (`tipoOperacion` distinto de `VENTA_CLIENTE`).

**Anti-objetivos (fracaso aunque funcione)**

- Que un fallo del SRI, de la Lambda o de Gmail impida cobrar una orden.
- Dos facturas para la misma venta, o un secuencial usado dos veces.
- Que una factura de prueba llegue al correo de un cliente real.
- Que la firma `.p12` o la contraseña de Gmail queden en el repositorio, en el código o en
  variables de Amplify.

## 3. Restricciones conocidas

- Negocio Popular RIMPE: IVA 0 % en todas las líneas; leyenda
  `CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE`; `obligadoContabilidad` NO.
- La factura lleva solo lo que cobra el local: el `costoEnvio` (motorizado externo) **no** entra
  (ver regla de liquidación a domicilio). Cortesía = descuento del 100 % y factura en 0,00, ya
  autorizada en celcer.
- Formas de pago: efectivo `01`, transferencia `20`.
- Firma `~/Documents/firma_1728831635.p12` (Banco Central), **vence el 2027-02-28**.
- SDK `github.com/OsirisRoman/sri-ecuador-go` v0.2.0: proyecto joven de un solo autor. Se fija la
  versión, se vendoriza y queda aislado detrás de la Lambda.
- El POS corre en AWS Amplify (Next 16, SSR en Lambda). Amplify no ejecuta Go.
- Las variables de entorno de producción pasan por el filtro `grep` de `amplify.yml`: toda
  variable nueva debe agregarse ahí.
- Las credenciales AWS de la Mac del desarrollador están vencidas (error de ECR al abrir la
  terminal) y hay que renovarlas antes de desplegar.
- La conexión AWS → SRI se probó solo desde la Mac. Hay que confirmarla desde CloudShell
  (`cel` y `celcer`) antes de crear nada.

## 4. Enfoques considerados

| Enfoque                                                           | Resumen                                                                                                                | Por qué sí / no                                                                                                         |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **1. Lambda como herramienta; el POS lleva el proceso** (elegido) | La Lambda no guarda nada: firma, envía, consulta y entrega. El POS reserva secuencial, guarda estado y XML en Postgres | Secuencial y estado en una sola base y en la misma transacción del cobro; la Lambda se puede reemplazar; sin VPC ni NAT |
| 2. Lambda dueña del proceso con cola SQS que escribe en la base   | El POS solo pide y lee                                                                                                 | Estado repartido en dos sistemas; la Lambda necesita acceso a la base (VPC + NAT ~USD 32/mes)                           |
| 3. Lambda dueña del proceso, XML en S3                            | POS más simple                                                                                                         | Dos fuentes de verdad; el bucket actual tiene una regla de retención que podría borrar facturas                         |

También se descartaron Docker en el PC del local (la firma quedaría en un equipo con inicio de
sesión automático y dependería de que esté encendido) y portar el SDK a TypeScript (sería
escribir la firma a mano).

Correo: el negocio no tiene dominio. Se eligió **Gmail con contraseña de aplicación** en una
**cuenta nueva solo para facturas**, no el correo principal. Se descartó SES con dominio
comprado (~USD 20/año) por ahora.

## 5. Decisiones del dueño (2026-12-09)

1. AWS Lambda en lugar de Docker local.
2. Dos Lambdas con el mismo código: `sri-facturacion-dev` (celcer) y `sri-facturacion-prod`.
3. Correo desde Gmail.
4. Enfoque 1.
5. No se guarda el XML firmado antes de enviar; se guarda la clave (o los datos que la
   determinan) antes de enviar y **solo el XML autorizado** después.
6. **La factura se emite sola cuando la orden queda pagada.** Esto reemplaza la decisión de
   noviembre ("solo el admin emite"). El admin supervisa y resuelve.
7. Se factura **solo cuando el cliente la pide** y v1 **exige correo**. (Propuesto por Claude y
   no objetado. Confirmar al aprobar.)

## 6. Diseño

### 6.1 Piezas

```text
POS (Amplify, Next)                         AWS
 cobro ─► Factura PENDIENTE (tx) ─invoke─►  Lambda sri-facturacion-{dev|prod}  (Go, arm64)
                                    ◄─────   ├─ Secrets Manager: .p12, clave .p12, Gmail
 guarda estado / XML autorizado              ├─► SRI  (celcer | cel)
 ─invoke "entregar"──────────────────────►   └─► smtp.gmail.com:587
 EventBridge Scheduler (30 min, 12:00–21:30) ─► Lambda {barrer} ─HTTP─► /api/facturas/barrido (una factura por llamada)
```

### 6.2 Lambda (sin estado)

Código en `sri-lambda/` en la raíz, como `whatsapp-agent/` y `print-agent-python/`. Parte del
arnés `scripts/sri-celcer/main.go` (rama `feat/sri-sdk-celcer`). Runtime `provided.al2023`,
arm64, 256 MB, timeout 60 s (lo necesita `barrer`). Se compila dentro de Docker (`golang:1.26`) porque el Go de la
Mac no funciona.

Se invoca con `lambda:InvokeFunction` y un JSON `{ "accion": ..., ... }`. No tiene URL pública.

| Acción      | Entrada                                                                                                   | Salida                                                                                      |
| ----------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `emitir`    | Datos de la factura: comprador, líneas, descuentos, pagos, `secuencial`, `fechaEmision`, `codigoNumerico` | `claveAcceso`, `estado`, mensajes SRI, `xmlAutorizado` y `fechaAutorizacion` si autorizó    |
| `entregar`  | `xmlAutorizado`, `correo`                                                                                 | `enviado: true` o error. Genera el RIDE con `ride.Generar` y envía XML + PDF                |
| `barrer`    | —                                                                                                         | Llama `POST /api/facturas/barrido` del POS hasta que no queden facturas, falle o pasen 50 s |
| `ride`      | `xmlAutorizado`                                                                                           | PDF en base64, para la descarga del admin                                                   |
| `consultar` | La misma solicitud                                                                                        | Como `emitir`, pero solo consulta (`ConsultarDocumento`), sin reenviar                      |

Contrato de reintento (verificado en el SDK v0.2.0): la Lambda vuelve a firmar desde la solicitud
congelada. Es seguro porque `xades.Huella` excluye la firma y el SDK vincula cada autorización con
el documento por esa huella. Si el SRI tiene **otro** comprobante con la misma clave, el SDK lo
reporta como `DISCREPANCIA`, que queda visible para revisión y nunca se reintenta sola.

- Recepción **incierta** o inexistente (`PENDIENTE`) → `emitir` (`Reanudar`: reenviar es seguro;
  43 o 70 pasan a consulta).
- Recepción **confirmada** (`EN_PROCESO`: RECIBIDA, 43 o 70) → `consultar`, sin reenviar. Un error
  transitorio nunca la devuelve a `PENDIENTE`.

- La clave sale **determinista** de `fechaEmision + RUC + ambiente + estab + ptoEmi + secuencial
  - codigoNumerico`. El POS guarda esos datos antes de invocar y puede reconstruir la clave para
    reintentar. Nunca se crea una clave nueva para la misma factura.
- Los datos del emisor (RUC, razón social, nombre comercial, direcciones, leyenda RIMPE,
  ambiente, algoritmo de firma) van en variables de entorno de la Lambda. El POS no los conoce,
  salvo `estab` y `ptoEmi`, que necesita para el secuencial.
- Algoritmo: SHA-1 en producción (es el que nombra la ficha). En dev, SHA-1 también.
- Con `SRI_AMBIENTE=pruebas`, `CORREOS_PERMITIDOS` es obligatoria: un correo fuera de la lista no
  se envía, y si la lista falta o está vacía no se envía a nadie. En producción la lista no se usa.
- Secreto por ambiente en Secrets Manager (`sri-facturacion/dev`, `sri-facturacion/prod`): `p12`
  (base64), `p12Password`, `gmailUsuario`, `gmailAppPassword`, `posBarridoToken`. Se lee una vez por arranque en
  frío.
- Rol de la Lambda: logs de CloudWatch y `secretsmanager:GetSecretValue` solo sobre su secreto.

### 6.3 Datos (Prisma)

**`Factura`**, una por orden (`ordenId` único):

- Ambiente, `estab`, `ptoEmi`, `secuencial` (nulo hasta reservarse), `fechaEmision`
  (YYYY-MM-DD, America/Guayaquil), `codigoNumerico`, `claveAcceso` (única, nula hasta la
  primera respuesta).
- Comprador: `tipoIdentificacion` (cédula `05`; RUC de persona natural `04`; pasaporte `06`),
  `identificacion`, `razonSocial`, `correo`.
- Estado: `SOLICITADA` → `PENDIENTE` → `AUTORIZADA` | `DEVUELTA` | `NO_AUTORIZADA` |
  `EN_PROCESO` | `DISCREPANCIA` (el SRI tiene otro comprobante con la misma clave), más
  `CANCELADA` (orden anulada antes de emitir) y `NO_EMITIDA` (los datos de la
  orden no permiten armar una factura válida; no se reserva secuencial).
- `solicitud` (Json): la solicitud fiscal **congelada** al reservar el secuencial. Reintentos,
  barrido y reenvíos usan ese JSON y nunca se reconstruye desde la orden, que puede cambiar.
- `reservadaHasta`: candado para que el cobro, el barrido y el admin no la procesen a la vez.
- `importeTotal`, `mensajesSri` (Json), `intentos`, `ultimoError`.
- `xmlAutorizado` (text), `fechaAutorizacion`.
- Correo: `correoEstado` (`PENDIENTE` | `ENVIADO` | `FALLIDO`), `correoEnviadoAt`, `correoError`.
- Anulación: `anularEnSri` (bool), `anuladaEnSriAt`, `anuladaEnSriPor`.
- Índice único `(ambiente, estab, ptoEmi, secuencial)`.

**`SecuencialFactura`** `(ambiente, estab, ptoEmi) → ultimo`, con el mismo patrón que
`ContadorOrdenDiaria`. El secuencial se reserva en la transacción que deja la orden pagada.

### 6.4 Captura de datos

- **Local y Digital, al cobrar:** un interruptor "Factura" con cédula, nombre y correo en los dos
  puntos de cobro: la vista compartida por QR o enlace y el modal propio de Digital. Se guarda
  antes del pago. Si solo falla ese guardado, el cobrador corrige o usa "Cobrar sin factura"; la
  factura se puede pedir después, el mismo día, desde la pantalla del admin. Las órdenes ya
  pagadas no abren la vista de cobro.
- **Al crear (`CrearOrden`):** el mismo interruptor envía los datos con la orden. Sirve para los
  domicilios con transferencia, que quedan pagados al crearse.
- **Digital:** línea en el mensaje de WhatsApp: `Factura <identificación> <nombre> <correo>`. El
  parser toma el número validado (cédula con módulo 10, o RUC de persona natural), el token con
  `@` y el resto como nombre. Si algo no valida, se rechaza la línea señalándola; nunca se
  adivina. El operador también puede llenarlo en el POS al crear o editar la orden.
- En ambos casos la validación vive en el backend (cédula, formato de correo, nombre no vacío).

### 6.5 Disparo: "la orden quedó pagada"

Una sola función de servidor, `prepararFacturaAlCobrar(tx, ordenId)`, se llama en la misma
transacción en cada lugar donde una orden pasa a `cobrada = true`:

- `lib/order-payment.ts` (cobro por QR y por lista)
- `lib/order-creation.ts` (domicilio con transferencia al crear; nunca en consumos de empleados)
- `app/api/ordenes/aprobacion/aprobar/route.ts`
- `app/api/ordenes/[id]/descuento/route.ts` (cortesía 100 % que deja la orden pagada en 0)
- `app/api/ordenes/[id]/items/route.ts` (ver 6.8)

Si la orden tiene una `Factura` en `SOLICITADA`, la pasa a `PENDIENTE` y reserva secuencial,
`fechaEmision` y `codigoNumerico`. **Después del commit**, la ruta invoca `emitir` con un límite
de ~10 s y guarda el resultado. Si la Lambda falla o tarda, la factura queda `PENDIENTE` y el
cobro responde igual de bien. La interfaz muestra el estado de la factura aparte del cobro.

### 6.6 Barrido

`POST /api/facturas/barrido`, protegido con token (patrón de `PRINT_AGENT_TOKEN`):

- `PENDIENTE` → `emitir`; `EN_PROCESO` → `consultar`; las dos con la solicitud congelada.
  `DISCREPANCIA` nunca se reintenta sola.
- `AUTORIZADA` con correo `PENDIENTE` o `FALLIDO` (menos de N intentos) → `entregar`.

Lo dispara EventBridge Scheduler cada 30 minutos, de 12:00 a 21:30 en `America/Guayaquil`, invocando la Lambda con `barrer`, que llama al
endpoint en bucle; cada llamada procesa **una** factura reclamada y responde si quedan más. Se
descartó _API destination_ porque corta a los 5 s y reintenta. También lo dispara el botón
"Reintentar" del admin. El correo nunca bloquea ni
reintenta la emisión. Con el POS corriendo en `localhost`, EventBridge no lo alcanza y el
barrido se prueba con el botón.

Cada uno de los lugares de 6.5 invoca la Lambda **después** de su commit, nunca dentro de la
transacción: la función de 6.5 devuelve el id de la factura a emitir y la ruta la invoca.

### 6.7 Contenido de la factura

- Una línea por `Item` (producto, cantidad, precio), con IVA 0.
- `recargo` (envases para llevar o domicilio) en su propia línea "Envases". Es ingreso del local.
- `descuento` de la orden prorrateado entre las líneas de producto (nunca sobre envases, igual que
  hoy). El último ajuste de centavos va a la línea mayor, para que la suma cuadre exacto.
- `importeTotal = total − costoEnvio`.
- Pagos por método según los `Cobro` confirmados. En domicilio el envío se descuenta del método
  que lo trajo (`metodoPagoPrevisto`), siguiendo la liquidación a domicilio. La suma de pagos
  debe ser igual a `importeTotal`; si no cuadra, la factura no se envía y queda error visible.
- `infoAdicional`: `Email` y número de orden.

### 6.8 Cambios después de emitir

- Mientras la `Factura` está en `PENDIENTE`, `EN_PROCESO`, `AUTORIZADA`, `DEVUELTA` o
  `NO_AUTORIZADA` o `DISCREPANCIA`, se bloquea editar ítems o descuento, agregar cortesías, corregir
  el cobro y cambiar el método de pago ("La orden tiene factura emitida").
- Anular una orden con factura `PENDIENTE`, `EN_PROCESO` o `AUTORIZADA` marca `anularEnSri = true`
  y la emisión sigue, porque el SRI pudo haberla recibido. Si termina `AUTORIZADA`, queda como
  "pendiente de anulación fiscal" y no se envía el correo. Si termina `DEVUELTA` o
  `NO_AUTORIZADA`, no hay nada que anular y la marca se quita. El admin la anula en el
  portal del SRI (plazo: hasta el día 7 del mes siguiente) y la marca como hecha en el POS. La
  orden se anula en el POS igual que hoy.
- Una orden anulada o rechazada por stock con factura en `SOLICITADA` o
  `NO_EMITIDA` pasa su factura a `CANCELADA`.

### 6.9 Pantalla del admin

Lista de facturas con fecha, orden, comprador, total y estado SRI/correo. Filtro de "requieren
atención" (`DEVUELTA`, `NO_AUTORIZADA`, correo `FALLIDO`, `anularEnSri`). Acciones:
"Reintentar", "Reenviar correo", "Corregir datos y reenviar" (solo `DEVUELTA`: misma clave y
mismo secuencial), "Marcar anulada en SRI" y "Descargar XML/RIDE".

### 6.10 Configuración

- POS: `FACTURACION_ENABLED`, `SRI_LAMBDA_NOMBRE`, `SRI_AMBIENTE`, `SRI_ESTAB`, `SRI_PTO_EMI`,
  `SRI_AWS_REGION` y `FACTURAS_BARRIDO_TOKEN`. Todas se agregan al `grep` de `amplify.yml`.
- Sin llaves de acceso: el POS usa el rol de cómputo SSR de Amplify **por rama** (producción solo
  invoca `-prod`, pruebas solo `-dev`); en local, el perfil AWS del desarrollador.
- Dependencia nueva: `@aws-sdk/client-lambda`, de la misma familia que `@aws-sdk/client-s3`.

## 7. Pasos de despliegue y prueba

**Lo que hace el dueño (no se puede automatizar):**

1. CloudShell en la región del POS: `curl` a `celcer` y a `cel` → ambos `200`.
2. Renovar las credenciales AWS de la Mac (o desplegar desde CloudShell).
3. Crear la cuenta Gmail de facturas, activar la verificación en dos pasos y generar una
   contraseña de aplicación.
4. Confirmar qué punto de emisión usa el Facturador en línea, y reservar otro para el POS
   (en pruebas se usó 001-002).
5. Revisar las ventas de 2026 contra el tope de USD 20.000 del régimen.

**Dev:** 6. Crear el secreto `sri-facturacion/dev` (la `.p12` en base64 sin pasar por la terminal del
chat; la contraseña con la ventana de macOS, como en el arnés). 7. Compilar en Docker, crear el rol y la función `sri-facturacion-dev` con `scripts/` + `aws`
CLI (`desplegar.sh dev`). 8. Prueba de humo con `aws lambda invoke`: tres casos adaptados del arnés (cédula + efectivo,
cédula + transferencia, cortesía en 0,00) → `AUTORIZADO` y correo a la dirección permitida.
Confirmar que Gmail no bloquea el acceso desde IPs de AWS. 9. Dar permiso de invocación al rol de la rama de pruebas (o al perfil local), poner las variables
en el POS de dev y correr el flujo completo:

- local: cobro QR con factura; cobro mixto
- digital: domicilio con transferencia (factura al aprobar/crear); domicilio en efectivo
  (factura al cobrar); línea `Factura` mal escrita → rechazo
- cortesía 100 %
- Lambda apagada (quitar permiso) → cobro OK, factura `PENDIENTE`, el barrido la completa
- correo fallido → reintento
- edición bloqueada y anulación con `anularEnSri`

**Producción:** 10. Secreto, función, rol SSR de la rama de producción y Scheduler de prod. Ambiente `PRODUCCION`,
SHA-1, punto del paso 4. 11. `FACTURACION_ENABLED=true` en Amplify. Primera factura real de monto bajo a la cédula del
dueño; verificarla en el portal del SRI y en el correo. 12. Antes del 2027-02-28: renovar la firma, probarla en dev y actualizar los dos secretos.

## 8. Lo que queda al constructor

- Estructura interna de `sri-lambda/` y el formato exacto del JSON.
- Tiempos del barrido y número máximo de reintentos de correo.
- El diseño visual de la pantalla del admin y del interruptor "Factura", siguiendo los
  componentes existentes.
- Si la Lambda corre en la misma región que Amplify (recomendado).

## 9. Riesgos abiertos

- Gmail puede bloquear inicios de sesión desde IPs de AWS o retirar las contraseñas de aplicación.
  Se prueba en dev (paso 8). La salida de emergencia es SES con dominio.
- Producción del SRI no está probada con el SDK (paso 11).
- La firma vence pronto (paso 12).
- Pregunta pendiente al SRI: rebote de correo. En v1 queda `FALLIDO` visible para el admin.

## 10. Cambios tras la revisión del plan (2026-12-09)

- Correo en pruebas: lista permitida obligatoria; vacía o ausente bloquea todo envío.
- Barrido con EventBridge Scheduler → Lambda `barrer` → POS, una factura por llamada, en lugar de
  _API destination_ (corta a los 5 s y reintenta). Candado `reservadaHasta` por factura.
- Rol de cómputo SSR de Amplify por rama, en lugar de usuarios IAM con llaves.
- Solicitud fiscal congelada al reservar el secuencial; estado `NO_EMITIDA` para datos inválidos.
- La corrección de cobro y el cambio de método de pago también se bloquean con factura emitida;
  anular durante una emisión en curso deja la factura pendiente de anulación fiscal si termina
  autorizada.
- Captura en los dos puntos de cobro (compartido y Digital) y al crear la orden; "Cobrar sin
  factura" si solo falla el guardado de los datos fiscales.
- Contrato de reintento: `emitir` (`Reanudar`) con recepción incierta y `consultar`
  (`ConsultarDocumento`) con recepción confirmada; la correspondencia entre la autorización y la
  solicitud se valida por huella, y si no coincide queda `DISCREPANCIA`.
