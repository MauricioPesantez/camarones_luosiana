# Revisión de sri-ecuador-go para el POS

Revisión del 28 de noviembre de 2026 de <https://github.com/OsirisRoman/sri-ecuador-go> (commit `986f90e`, etiqueta `v0.2.0`), cruzada con [Integración facturación electrónica SRI.md](Integración%20facturación%20electrónica%20SRI.md).

## Veredicto

**Es la mejor base encontrada hasta ahora para emitir facturas desde el POS, pero no se puede usar tal cual.** Hace bien lo que el informe anterior marcaba como "no escribir a mano" (firma XAdES-BES, canonicalización, SOAP, estados del SRI) y trae evidencia que ninguna librería Node evaluada tenía: facturas **AUTORIZADAS** por el ambiente de pruebas del SRI con un certificado real. Tres cosas impiden adoptarlo sin más:

1. **Está en Go y el POS es Next.js en AWS Amplify.** Hace falta un servicio aparte.
2. **El caso exacto del negocio (Negocio Popular RIMPE) no está probado contra el SRI.** El SDK acepta la leyenda parcheando el XSD en memoria (decisión D7, "revisable").
3. **Es un proyecto de dos semanas, de un solo autor, nunca usado en producción.**

Recomendación: usarlo **como servicio de firma y transmisión** detrás de un único punto de emisión del POS, después de una prueba en `celcer` con el certificado y el RUC reales.

## Qué es

| Dato | Valor |
|---|---|
| Lenguaje | Go 1.26, sin cgo |
| Tamaño | ~15.000 líneas de código + ~8.300 de pruebas |
| Licencia | Apache 2.0 (sin el problema AGPL de `firmaec.js`) |
| Dependencias | 3: `cB-Sigma/xsd`, `go-pkcs12`, `x/crypto` |
| Historia | Creado el 15-nov-2026; 94 commits entre el 14 y el 16 de noviembre; sin cambios desde entonces |
| Comunidad | 11 estrellas, 2 forks, 0 issues; un autor (Osiris Román) |
| Versión | v0.2.0, pre-release; la API puede cambiar |
| CI | Verde: pruebas con `-race`, `govulncheck`, `go mod verify`, contraste con `xmlsec1` y `xmllint`, fuzzing breve |
| Desarrollo | Declara abiertamente haberse hecho con IA |

## Qué hace (y qué cubre del POS)

| Necesidad del POS | ¿Lo cubre? | Notas |
|---|---|---|
| Factura 1.1.0 a consumidor final y con cédula/RUC | Sí, ✅ autorizada en pruebas | Límite de USD 50 a consumidor final ya validado (`factura.LimiteConsumidorFinal`) |
| IVA 0 % en todas las líneas | Sí | `comprobante.IVA0`. La regla estricta de redondeo (D17) no afecta a tarifa 0 |
| Leyenda `CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE` | Parcial, 🚧 | Constante `comprobante.RimpeNegocioPopular`; XSD ajustado en memoria. **Sin prueba en el SRI** |
| Propina en 0.00 | Sí | Campo obligatorio; advertencia si supera el 10 % |
| Formas de pago: efectivo y transferencia | Sí | `PagoSinSistemaFinanciero` (01) y `PagoOtrosSistFinanciero` (20) |
| Cortesía = descuento 100 % / factura en cero | Sin regla que lo impida | La aceptación por el SRI sigue sin probar (igual que en el informe anterior) |
| Clave de acceso de 49 dígitos | Sí, ✅ | `GenerarClaveAcceso`, módulo 11 |
| Firma XAdES-BES | Sí, ✅ | RSA-SHA256 por defecto, RSA-SHA1 disponible. Ver punto 4 abajo |
| Recepción y autorización SOAP | Sí, ✅ | Reintentos, códigos 43 y 70, espera con backoff |
| Reenvío seguro tras corte de red | Sí, ✅ | `Reanudar` con el mismo XML firmado; compara lo autorizado con lo enviado por huella SHA-256 |
| Corrección con misma clave y secuencial (ficha 5.10) | Sí, ✅ | Autorizado en pruebas |
| RIDE en PDF | Sí, 🧪 | Generador propio, código de barras, logo. Solo Windows-1252 (tildes y ñ bien; emojis salen `?`) |
| Correo con XML y RIDE | Sí, 🧪 | Paquete `correo` por SMTP |
| Fecha de emisión en hora de Ecuador | Sí | `comprobante.Hoy()` con zona fija −05:00 (no depende de tzdata) |
| Pruebas sin tocar el SRI | Sí | `sritest`: simulador en memoria con certificado desechable |
| Secuenciales | **No** | Responsabilidad del POS |
| Guardar comprobantes y estados | **No** | Responsabilidad del POS |
| Barrido de pendientes (`RECIBIDO`) | **No** | Responsabilidad del POS |
| Anulación | **No** | Se hace en el portal; de todos modos, a consumidor final ya no se anula |
| Contingencia ante caída del SRI | **No** | No existe procedimiento oficial |

## Qué revisé en el código

Lectura directa de `sri.go`, `xades/`, `certificado/`, `ws/`, `esquema/`, `comprobante/` y `factura/`, además de toda la documentación (`docs/`).

**Bien resuelto:**

- **Estados del SRI.** `sri.go` separa firmado, recibido, devuelto, no autorizado, autorizado y discrepancia. Un estado vacío o desconocido nunca se convierte en rechazo: queda pendiente para no emitir otro comprobante mientras el original sigue en curso. Es justo el riesgo de multa que señalaba el informe anterior.
- **Verificación de lo autorizado.** Compara el comprobante devuelto por el SRI con el enviado por huella de su forma canónica, no por posición ni por bytes. Detecta si el SRI tiene otra versión con la misma clave.
- **Seguridad.** Ambiente obligatorio y sin valor por defecto; se niega a firmar para otro RUC si se configura `Config.RUC`; la contraseña del `.p12` no se registra; respuestas HTTP limitadas en tamaño; TLS por defecto (no hay `InsecureSkipVerify`); límites contra XML hostil (DOCTYPE rechazado, coste lineal de la canonicalización, tope de referencias en la firma).
- **Certificado.** Carga `.p12` con varias bolsas (el problema conocido de los del Banco Central), elige la clave que firma y comprueba que clave y certificado coincidan. `X509IssuerName` se genera al estilo Java, que es lo que valida el SRI.
- **Decimales exactos.** Tipo `decimal.Decimal` propio; nada de `float64`.
- **Documentación honesta.** Cada capacidad declara si se probó contra el SRI o solo en local, y lo pendiente está explicado ([`docs/capacidades.md`](https://github.com/OsirisRoman/sri-ecuador-go/blob/main/docs/capacidades.md), [`docs/pendientes.md`](https://github.com/OsirisRoman/sri-ecuador-go/blob/main/docs/pendientes.md)).

**Lo que no pude verificar:**

- **No ejecuté las pruebas.** El Go instalado en esta Mac es un binario x86 sin Rosetta ("bad CPU type"). Me apoyo en el CI de GitHub, verde en el último run programado del 23-nov.
- **Las "auditorías independientes"** están documentadas en el repo, pero no hay forma de saber quién las hizo; el informe original de la primera no está publicado. Lo tomo como evidencia del autor, no de terceros.
- **Los resultados contra el SRI** están resumidos y sanitizados ([`docs/pruebas-sri.md`](https://github.com/OsirisRoman/sri-ecuador-go/blob/main/docs/pruebas-sri.md)); no hay XML ni respuestas originales.

## Riesgos

| # | Riesgo | Gravedad | Mitigación |
|---|---|---|---|
| 1 | **Leyenda Negocio Popular.** El XSD publicado la rechaza; el SDK la acepta con un ajuste en memoria (D7). **Actualización 28-nov:** el RIDE de una factura del negocio, ya autorizada y emitida con el Facturador en línea del SRI, muestra `CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE`. El propio SRI emite y autoriza esa leyenda, lo que respalda el ajuste del SDK | Baja (era Alta) | Queda confirmarlo con una factura del SDK en `celcer`. No se pudo bajar el XML del portal; el RIDE sale de los mismos datos |
| 2 | **Un solo autor, dos semanas de vida, sin producción** | Alta | Fijar la versión (`@v0.2.0`), vendorizar el código, y aislarlo en un servicio que se pueda cambiar por otro (u otro proveedor) sin tocar el POS |
| 3 | **Un solo certificado probado** (Banco Central). Si el del negocio es de otra entidad (Security Data, Uanataca, ANF…), el `X509IssuerName` puede fallar | Media | `go run ./cmd/sri certificado` con el `.p12` real y una factura en `celcer` |
| 4 | **Firma en SHA-256 por defecto.** El SRI la autorizó en pruebas (esto responde la incógnita 16 del informe anterior), pero la ficha nombra SHA-1 y producción no está probada | Media | Configurar `Algoritmo: xades.SHA1` en producción hasta tener evidencia, o probar SHA-256 primero en una factura real de bajo monto |
| 5 | **Go en un stack Next.js/Amplify.** Amplify no ejecuta Go | Media | Ver arquitectura abajo |
| 6 | **Catálogos que caducan** (ficha v2.34) | Baja para nosotros | Solo usamos IVA 0 % y formas de pago 01/20; revisar si el SRI publica ficha > 2.34 |
| 7 | **Dependencia `cB-Sigma/xsd`** también joven y de un solo autor | Baja | Si falla, el SRI devuelve con 35 (no se autoriza algo inválido); está fijada en `go.sum` |

## Cómo encajaría en el POS

El POS corre en AWS Amplify (Next.js, serverless) y ya tiene un agente local en Python para impresión. Opciones:

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| **A. Microservicio Go en AWS (recomendada)** | Un binario pequeño con el SDK expuesto por HTTP (`POST /emitir`, `POST /reanudar`, `GET /consultar`), en Lambda o en una instancia mínima. El `.p12` y su contraseña en Secrets Manager. El POS guarda secuencial, XML firmado y estado en Postgres | Mismo lado de la nube que la base; el SDK se usa como fue diseñado; el `.p12` no sale de AWS | Un servicio más que desplegar y mantener; Go nuevo en el proyecto |
| B. Junto al agente de impresión | Mismo patrón, pero en la máquina del local con systemd | Reutiliza infraestructura existente | Depende de la red y la máquina del local; el `.p12` queda en un equipo físico |
| C. Portar a TypeScript | Reimplementar con su [referencia técnica](https://github.com/OsirisRoman/sri-ecuador-go/tree/main/docs/referencia) y sus [vectores de prueba](https://github.com/OsirisRoman/sri-ecuador-go/tree/main/vectores) | Un solo lenguaje | Es justo escribir la firma a mano, lo que el informe anterior desaconseja |

Con A o B, lo que sigue siendo del POS es lo de la sección "Arquitectura mínima" del informe anterior: tabla de comprobantes con índice único en clave y en `(estab, ptoEmi, tipo, secuencial)`, secuencial reservado en la misma transacción, guardar el XML firmado **antes** de enviar, y un barrido periódico de los `RECIBIDO` con `ConsultarDocumento`.

## Próximos pasos sugeridos

1. ~~Revisar la leyenda en una factura autorizada del Facturador.~~ Hecho el 28-nov con el RIDE: lleva `CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE` y `OBLIGADO A LLEVAR CONTABILIDAD: NO`. Las direcciones van con el formato del RUC ("Calle: … Numero: … Interseccion: …"), y conviene copiarlas igual en `dirMatriz` y `dirEstablecimiento`.
2. ~~Correr las pruebas.~~ Hecho el 28-nov en Docker (imagen `golang:1.26`, arm64), sin instalar nada en la Mac: `go vet` limpio y `go test -race ./...` con los 19 paquetes en `ok`. Las pruebas `internal/interop` se saltan sin `xmlsec1`/`xmllint`. El ejemplo `ejemplos/emision` termina en AUTORIZADO contra el simulador. Con el caso del POS (datos ficticios), el simulador autorizó tres facturas a IVA 0 % con la leyenda Negocio Popular: consumidor final con efectivo, ñ y `&`; cédula con transferencia; y cortesía total en 0,00. Una factura a consumidor final de 50,01 se rechaza localmente, como corresponde. El XSD literal del SRI rechaza la leyenda y el ajuste D7 la acepta, como se documenta. Detalle menor: el RIDE imprime la hora de autorización tal como llega; el simulador la da en UTC, mientras que el SRI real la da en −05:00.
3. Con el `.p12` real: `go run ./cmd/sri certificado` y una factura de prueba en `celcer` con IVA 0 %, leyenda Negocio Popular, consumidor final y forma de pago 01. Repetir con cédula, con transferencia (20) y con cortesía total (factura en cero).
   **Primer intento, 28-nov:** la firma que sirve es `firma_1728831635.p12`, del Banco Central, a nombre del titular del RUC, con el RUC 1728831635001 declarado, RSA 2048, vigente hasta el **28-feb-2027**. Con ella el SDK carga el certificado, firma y llega a `celcer`. La contraseña del Facturador no abre las otras dos `.p12` de la Mac (`Documents/firma.p12` y `Downloads/firma_0301679890.p12`), ni con `openssl` ni con el SDK. Los tres casos volvieron **DEVUELTO** con el código 35, "No existe un contribuyente registrado con el RUC", porque el RUC no tiene habilitado el ambiente de pruebas. Falta solicitarlo ([trámite](https://www.gob.ec/sri/tramites/autorizacion-ambientes-pruebas-comprobantes-electronicos)) y volver a correr.

   **Segundo intento, 28-nov a las 21:08, con el ambiente de pruebas ya habilitado:** el SDK reenvió los mismos tres XML firmados con la misma clave (ficha 5.10), y los tres quedaron **AUTORIZADOS**, verificados por huella:

   | Caso | Firma | Forma de pago | Importe | Resultado |
   |---|---|---|---|---|
   | Consumidor final, con ñ y & | RSA-SHA1 | 01 | 12,50 | AUTORIZADO |
   | Cédula del titular | RSA-SHA256 | 20 | 12,00 | AUTORIZADO |
   | Cortesía total | RSA-SHA1 | 01 | **0,00** | AUTORIZADO |

   Con esto se cierran tres dudas en el ambiente de pruebas del SRI: el SRI acepta la leyenda `CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE` en el XML (riesgo 1 cerrado); acepta una factura en 0,00, así que la cortesía como descuento del 100 % es viable; y acepta firmas SHA-1 y SHA-256 con el certificado del Banco Central. Producción sigue sin probarse.
4. Si todo autoriza, decidir entre las opciones A y B y diseñar el punto de emisión.

## Auditoría de fugas de información e instrucciones para IAs (28-nov-2026)

Revisión de `sri-ecuador-go` v0.2.0 y de sus dependencias, enfocada en si el código puede sacar datos fuera de la máquina y en si contiene texto dirigido a asistentes de IA.

**Veredicto: no se encontró ninguna fuga.** El código solo se conecta a los servidores del SRI, y a un servidor de correo únicamente si la aplicación lo configura.

| Qué se revisó | Resultado |
|---|---|
| Conexiones de red del SDK | Un único punto de envío (`ws.post`), y todas sus llamadas van a `c.ep.*`, cuyas direcciones fijas son `https://celcer.sri.gob.ec` (pruebas) y `https://cel.sri.gob.ec` (producción). Solo se envía el XML firmado o la clave de acceso. Usa TLS y no desactiva la verificación del certificado |
| Correo (`correo`) | Solo se conecta al servidor SMTP que configure la aplicación, con TLS 1.2 o superior. No hay destinatarios ni copias ocultas fijas. Nuestro arnés no lo usa |
| Simulador (`sritest`) | Servidor local en memoria; no sale a internet |
| Código que se ejecuta solo al importar (`init`) | Solo en `internal/qa`, la herramienta de pruebas del autor, que no se compila en nuestro programa |
| Variables de entorno | El SDK no las lee. Solo las leen la línea de comandos, los ejemplos y las herramientas de prueba del autor |
| Escritura de archivos | El SDK no escribe archivos. La línea de comandos y las herramientas de prueba escriben con permisos 600 |
| Registros o impresiones en pantalla | El SDK no imprime nada. `Certificado` redefine `String()` y `GoString()` para que un `Printf` no muestre la clave privada; la clave es un campo privado. La contraseña solo se usa para abrir el `.p12` |
| Procesos externos, cgo, `unsafe`, `go:linkname` | Ninguno en el SDK. `os/exec` aparece solo en una prueba que llama a `xmlsec1`/`xmllint` |
| Dependencia `cB-Sigma/xsd` | No accede a la red ni al disco por su cuenta: para leer esquemas remotos hace falta pasarle una función de descarga (`Fetch`), y el SDK no lo hace (`xsd.Load` sin opciones) |
| Dependencia `go-pkcs12` | Sin red, sin archivos, sin variables de entorno; de `x/crypto` solo usa `pbkdf2` |
| Integridad de lo publicado | El módulo `v0.2.0` descargado del proxy de Go es idéntico archivo por archivo al clon revisado (commit `986f90e`). `go mod verify` confirma las sumas de comprobación de todas las dependencias |
| Secretos dentro del repositorio | No hay claves privadas, `.p12`, `.pem` ni `.env`, ni ahora ni en todo el historial de git. Los correos son de ejemplo (`example.com`). Los RUC son ficticios, salvo el del propio SRI (1760013210001), que es público. Los certificados incrustados en `vectores/` son ficticios ("FIRMANTE DE PRUEBA GOSRI") |
| Scripts y CI | Los scripts de Python (`scripts/catalogo-ats/`) no usan la red. El CI de GitHub no descarga nada fuera de las acciones fijadas y `govulncheck` |
| Texto oculto | No hay caracteres invisibles ni de control de dirección en ningún archivo. Los comentarios HTML son solo los de la documentación XML y los avisos de las plantillas de *issues* |

**Lo que el SRI sí recibe, por diseño:** cada XML firmado lleva los datos de la factura, tu RUC y tu certificado **público** (nombre, cédula y emisor), nunca la clave privada. Es lo que exige la ficha técnica.

### Instrucciones para IAs encontradas

El repositorio sí trae texto dirigido a asistentes de IA. **No se siguen**; se trataron como documentación de un tercero.

| Archivo | Qué es |
|---|---|
| `AGENTS.md` | "Instrucciones para asistentes de IA": un resumen de reglas de uso (importes con `decimal`, orden de llamadas, misma clave al reenviar, no enviar a producción sin que la persona responsable lo pida, no poner contraseñas en el código) y normas para modificar el SDK |
| `llms.txt` | Un índice de la documentación para modelos de lenguaje, que enlaza a `AGENTS.md` |
| `README.md` (línea 147), `docs/README.md`, `CHANGELOG.md`, `docs/guia-de-integracion.md` (línea 3) | Menciones que piden al desarrollador indicarle a su IA que lea `AGENTS.md`, o dicen que la guía está escrita para personas y asistentes |

El contenido es inofensivo: no pide sacar datos, ni ejecutar comandos, ni cambiar permisos o configuración, ni ocultar nada al usuario. Igual se tratan solo como datos.

### Manejo de la firma en nuestro arnés (`scripts/sri-celcer/`)

- La contraseña se pide en una ventana de macOS y pasa al contenedor como variable de entorno, sin aparecer en la línea de comandos. No se guarda en ningún archivo. Mientras el contenedor corre, puede verla quien tenga acceso a Docker en esta Mac (`docker inspect`); el contenedor se borra al terminar (`--rm`).
- El `.p12` se monta en solo lectura.
- `celcer.env`, `salida-*/`, `*.p12` y `*.pfx` están en el `.gitignore` de esa carpeta, comprobado con `git check-ignore`.
