# Nómina quincenal — diseño

Fecha: 2026-12-01 · Rama: `feature/nomina-quincenal` · Estado: borrador para aprobación

## Intención

El dueño paga a todo el equipo por quincena y hoy no tiene cómo saber, con datos del sistema, cuánto le toca a cada uno. Quiere que el servidor calcule el neto de cada empleado: media quincena de sueldo, más horas extra, menos faltas y tiempo no trabajado, menos los adelantos y consumos pendientes que ya viven en el estado de cuenta. El cálculo es responsabilidad del backend; la UI solo muestra lo que devuelve la API y envía decisiones.

Los empleados no marcan entrada ni salida y no se les va a pedir que lo hagan: no estarían listos y olvidarían las horas. Por eso el admin carga un horario fijo por empleado y anota solo las excepciones.

## Objetivos

- Ficha por empleado: sueldo mensual y horario semanal fijo (entrada, salida, minutos de almuerzo, días de descanso), con fecha desde la que rige.
- Registro por excepción: el admin anota, para un día, entrada real, salida real o falta. Lo no anotado se asume cumplido según horario.
- Cálculo del neto de la quincena en el servidor, recalculado cada vez que se consulta mientras no esté pagada.
- Confirmación del pago, dividido entre efectivo de la caja abierta y dinero fuera de caja, con el descuento de deuda aplicado en la misma transacción.
- Reverso de un pago confirmado con motivo, sin borrar nada.

## No objetivos

- IESS (aportes), décimo tercero y cuarto, fondos de reserva, vacaciones, utilidades. Decisión del dueño: nómina operativa, no legal completa.
- Recargo de horas extra (50 % / 100 %). Decisión del dueño: la hora extra vale lo mismo que la hora normal.
- Horarios rotativos o por semana. El horario es fijo por empleado.
- Marcación de entrada/salida por parte del empleado.
- Feriados, permisos remunerados, multas.
- Vista del empleado sobre su quincena en **Mis descuentos** (se puede agregar después leyendo el snapshot del pago).
- Devolver saldo a favor del empleado (igual que hoy, no se paga físicamente).

## Anti-objetivos (fallaría aunque "funcione")

- Que un número calculado en el navegador llegue a guardarse o a mover dinero.
- Que el admin confirme un pago con un total distinto del que vio, sin enterarse.
- Que el cuadre de caja del día no refleje el efectivo que salió para sueldos.
- Que una quincena pagada cambie de valor después (por una novedad tardía, un cambio de sueldo o de horario).
- Que un doble clic o un reintento de red registre dos pagos o dos salidas de efectivo.

## Reglas de cálculo (acordadas)

Todas las fechas y horas son locales de `America/Guayaquil` (usar `lib/fecha-ecuador.ts`).

- **Quincenas:** del 1 al 15 y del 16 al último día del mes. Identificador `YYYY-MM-1` / `YYYY-MM-2`.
- **Valor hora** = sueldo mensual ÷ 240. **Valor día** = sueldo mensual ÷ 30.
- **Jornada pagada del día** = (salida − entrada) − almuerzo, según horario. Ejemplo: 12:00–21:00 con 60 min de almuerzo = 8 h. El almuerzo se asume siempre tomado.
- **Día con novedad de horario:** el admin anota entrada real, salida real o ambas; lo no anotado toma el valor del horario. Tiempo trabajado = (salida real − entrada real) − almuerzo. Diferencia = trabajado − jornada pagada.
  - Diferencia positiva → minutos extra, pagados al valor hora normal.
  - Diferencia negativa → minutos descontados, al valor hora normal.
  - Llegar una hora tarde y salir una hora tarde da cero.
- **Bloques de 15 minutos completos**, en ambos sentidos: `floor(|diferencia| / 15) × 15`. 14 minutos no cuentan ni a favor ni en contra.
- **Turno que pasa de medianoche:** una salida anterior a la entrada se interpreta como del día siguiente y pertenece al día en que empezó el turno.
- **Falta:** descuenta un valor día completo. Solo se puede anotar en un día laborable según horario.
- **Descuento de deuda — el admin elige qué descontar** (decisión del dueño, 2026-12-01): al pagar se muestran **todos** los adelantos, consumos y el saldo de apertura pendientes, uno por fila, marcados por defecto. El admin desmarca lo que no quiere descontar esta quincena o descuenta solo una parte de un documento ("Descontar menos"). Lo no descontado sigue pendiente para la próxima quincena. Si todo lo pendiente no cabe en lo ganado, la propuesta marca completos los documentos del más antiguo al más nuevo hasta cubrirlo; el primero que no entra completo va parcial y el resto queda sin marcar. La suma elegida nunca puede superar lo ganado.
- **Deuda por documento:** hoy la cuenta es un saldo corrido. El servidor reconstruye cuánto queda de cada documento (`lib/employee-debt.ts`): los reversos restan de su documento de origen, los descuentos de Nómina guardan exactamente qué descontaron de cada documento (`detalle.asignacion` del movimiento `DESCUENTO_SUELDO`) y los descuentos manuales anteriores, que no tienen asignación, cubren primero lo más antiguo. La suma de los pendientes siempre es igual al saldo de la cuenta.
- **Pago el mismo día del cierre de quincena:** se puede pagar desde el último día de la quincena, aunque el turno siga abierto; los días sin novedad cuentan como cumplidos.
- **Novedad tardía → ajuste** (decisión del dueño): una novedad sobre un día de una quincena ya pagada se acepta. El pago hecho no se toca; la diferencia aparece como línea "ajuste quincena anterior" en la siguiente quincena del empleado.
- **Pago en orden** (decisión del dueño, 2026-12-01): no se puede pagar una quincena si el mismo empleado tiene una anterior sin pagar (con días contratados o ajustes pendientes). Así el ajuste siempre cae en la quincena pendiente más próxima a la original.
- **Empleado que ya salió:** si queda un ajuste pendiente y no hay días contratados después, la quincena siguiente a su salida aparece en Nómina con base $0 y solo el ajuste, y se paga como liquidación final.
- **Fecha de salida:** es el último día trabajado e incluido en el cálculo. Se guarda como una versión de ficha inactiva que rige desde el día siguiente.
- **Neto** = base + extras − tiempo descontado − faltas ± ajustes de quincenas anteriores − deudas elegidas.

## Enfoques considerados

1. **Calcular siempre al consultar y congelar al pagar** — _elegido por el dueño._ Se persiste solo lo que no se deriva: ficha, novedades y pago confirmado con su snapshot. Mientras la quincena está abierta, cualquier lectura recalcula; al pagar, el servidor recalcula dentro de la transacción y rechaza si difiere de lo que vio el admin. Sin totales guardados que puedan desincronizarse. Con ~10 empleados el costo del cálculo es despreciable.
2. **Quincena como documento con estado y totales guardados.** Más fácil listar históricos, pero cada novedad, cambio de sueldo u horario obliga a mantener el total sincronizado; un fallo a medias deja totales incorrectos, y alguien debe "abrir" cada quincena. Descartado.
3. **Fila de asistencia por empleado y día.** ~150 filas por quincena que nadie revisa, cuando el dueño ya decidió registrar solo excepciones. Descartado.

## Cómo se construye

### Piezas existentes que se reutilizan

- **Estado de cuenta** (`MovimientoCuentaEmpleado`, `lib/employee-account.ts`): saldo pendiente y bloqueo por empleado (`lockEmployeeAccount`).
- **Descuento de sueldo** (`LiquidacionEmpleado`, `app/api/empleados/[id]/liquidaciones/route.ts`) y su reverso (`.../revertir`). Su cuerpo transaccional se extrae a una función de `lib/` para que la ruta existente y el pago de quincena lo compartan; la ruta existente debe seguir comportándose igual. Desde el pago, la función recibe `fechaDescuento` = fecha local del pago y usa la `cuentaRevision` leída dentro de la misma transacción (ya bloqueada), sin `expectedRevision` externo: la protección contra cambios la da `calculoHash`, que incluye el saldo pendiente.
- **Descuento de sueldo suelto vs. nómina:** para un empleado **con ficha de nómina vigente hoy** (activa y con `vigenteDesde` ≤ hoy) la ruta suelta de descuento se rechaza (409) y el botón se oculta; el descuento de deuda solo ocurre dentro del pago de quincena. Si no, un descuento suelto a mitad de quincena bajaría la deuda sin bajar el pago y la deuda quedaría perdonada. Empleados sin ficha, o con ficha que empieza a regir en el futuro, siguen usando la ruta suelta como hoy. _(Decisión del dueño, 2026-12-01.)_
- **Retiro de caja** (`RetiroCaja`): la parte en efectivo del pago es un retiro con categoría nueva `sueldo` y el empleado como beneficiario. El cuadre ya resta los retiros del día (`lib/cuadre-server.ts`), así que no hay que tocar el cuadre. A diferencia de `adelanto`, un retiro `sueldo` **no** genera cargo en la cuenta del empleado. Se crea desde el servidor dentro del pago, no desde el formulario de retiros (que sigue siendo solo para meseros y no debe ofrecer la categoría `sueldo`).
- **Caja**: `bloquearCajaAbierta(tx)` + `obtenerDatosCuadre(fecha, tx)` / `resumirDatosCuadre(...).efectivoEnCaja` dan el efectivo esperado bajo candado (el corte de turno los usa para guardar el esperado). La validación "el efectivo alcanza" **no existe hoy** en ningún flujo, retiros incluidos: es código nuevo, solo para el pago de quincena.
- **Anulación de retiros:** `PATCH /api/retiros/[id]/anular` debe rechazar retiros de categoría `sueldo`; solo se anulan a través del reverso del pago, para que `PagoQuincena` nunca quede `pagado` sin el efectivo detrás.
- **Comprobantes**: `lib/employee-print.ts` y la cola de `PrintJob`. Al pagar la quincena se imprime **un solo** ticket, el de nómina, que ya muestra la deuda descontada; el descuento de sueldo que se crea dentro del pago no encola su propio ticket.

### Datos nuevos (migración aditiva, sin tocar migraciones aplicadas)

- **`FichaNomina`** — versión de la ficha de un empleado. `empleadoId`, `vigenteDesde` (fecha local), `sueldoMensual` (Decimal 10,2), `horario` (JSON con los 7 días: `null` = descanso, o `{ entrada: "HH:MM", salida: "HH:MM", almuerzoMin }`), `fechaIngreso`, `fechaSalida?`, autor y `createdAt`. Inmutable: cambiar sueldo u horario crea otra versión con nueva `vigenteDesde`. Para cada día se usa la versión vigente ese día.
- **`NovedadAsistencia`** — append-only. `empleadoId`, `fecha` (YYYY-MM-DD), `tipo` (`HORARIO` | `FALTA` | `ANULACION`), `entradaReal?`, `salidaReal?`, `motivo?`, autor, `reemplazaId?`, `createdAt`. Para un día vale la última novedad vigente; corregir es agregar otra que reemplaza a la anterior; `ANULACION` deja el día como horario normal.
- **`PagoQuincena`** — `empleadoId`, `periodo`, totales (`base`, `extras`, `tiempoDescontado`, `faltas`, `descuentoDeuda`, `neto`), `montoCaja`, `montoFuera`, `notaFuera?` (p. ej. "transferencia Pichincha"), `snapshot` (JSON del cálculo completo, días y fichas usadas), `calculoHash`, `liquidacionId?`, `retiroId?`, `estado` (`pagado` | `revertido`), datos de reverso, `idempotencyKey` único, `requestHash`. Índice único parcial: un solo pago `pagado` por `(empleadoId, periodo)`.
- Origen nuevo en `PrintJob` para el comprobante del pago (ampliar el check de "exactamente un origen", como se hizo con liquidaciones).

### Cálculo

`lib/nomina.ts`: función pura `calcularQuincena({ periodo, fichas, novedades, saldoPendiente })` → desglose por día y totales. Sin Prisma ni `Date.now()` adentro. Dinero con `Prisma.Decimal`. Las "líneas" son los totales del desglose: base, extras, tiempo descontado, faltas, deuda. Cada una se acumula con precisión exacta (sin redondear por día) y se redondea a centavos una sola vez (half-up) al final; el neto es la suma de esas líneas redondeadas. Así $450 en una quincena de 16 días da exactamente $225,00. El desglose por día que ve el admin muestra minutos y valores informativos; el dinero oficial son las líneas.

- **Base con sueldo cambiante o ingreso/salida a mitad de quincena:** base = Σ por cada día contratado de la quincena de `sueldo_del_día / (2 × días_de_la_quincena)`. Una quincena completa con sueldo fijo da exactamente sueldo ÷ 2 (sea de 13, 15 o 16 días). _(Decisión del diseñador.)_
- **Extras, descuentos y faltas** usan el sueldo de la ficha vigente ese día.
- **Trabajo en día de descanso:** si el admin anota entrada y salida en un día de descanso, todo el tiempo trabajado (menos almuerzo) cuenta como extra. El almuerzo que se resta es el más largo de los días laborables de su horario. _(Decisión del diseñador.)_
- **Ajustes:** para cada quincena pagada (no revertida) del empleado, ajuste pendiente = (recalcular esa quincena con las novedades actuales, sin deuda) − (sus totales en el snapshot del pago) − (ajustes de esa quincena ya incluidos en pagos posteriores no revertidos). Cada `PagoQuincena` guarda en su snapshot qué ajustes aplicó y de qué periodo. Si un pago se revierte, sus ajustes vuelven a quedar pendientes solos. Si se revierte y se vuelve a pagar la quincena **original**, el nuevo pago ya incluye la novedad; el ajuste ya pagado en una quincena posterior aparece entonces como ajuste negativo en la siguiente, con el texto "ya pagado en <periodo>", para que no se pague dos veces. Para que el ajuste salga solo de novedades, una ficha nueva no puede tener `vigenteDesde` dentro de una quincena ya pagada (el sueldo cambia hacia adelante, como acordó el dueño).
- **Bruto negativo** (más faltas que base): el cálculo lo muestra y el pago se rechaza con un mensaje claro. _(Decisión del diseñador.)_
- `calculoHash` = hash del resultado del cálculo (no de la petición), para detectar que algo cambió entre ver y pagar.

### API (solo `admin`)

- `GET/POST /api/admin/nomina/fichas` — ver y versionar fichas.
- `GET /api/admin/nomina?periodo=` — lista de empleados con ficha y su cálculo (o el snapshot si ya está pagado) + `calculoHash`.
- `GET /api/admin/nomina/[empleadoId]?periodo=` — detalle por día.
- `POST /api/admin/nomina/novedades` — agregar, corregir o anular novedad. Acepta fechas de quincenas pagadas (generan ajuste); rechaza fechas futuras.
- `POST /api/admin/nomina/[empleadoId]/previsualizar` — `{ periodo, seleccion, montoCaja? }` → el cálculo con esa selección y `montoFuera`. No escribe; la UI lo llama en cada cambio para no calcular en el navegador.
- `POST /api/admin/nomina/pagos` — `{ empleadoId, periodo, calculoHash, seleccion: [{ movimientoId, monto }], montoCaja, montoFuera, notaFuera?, clientRequestId }`. `calculoHash` cubre lo que puede cambiar por detrás (novedades, ajustes, deudas pendientes), no la selección.
- `POST /api/admin/nomina/pagos/[id]/revertir` — `{ razon, clientRequestId }`.

**Transacción del pago** (orden de candados como el resto del código: caja antes que empleado):

1. Si `montoCaja > 0`: `bloquearCajaAbierta(tx)`.
2. `lockEmployeeAccount(tx, empleadoId, false)`; idempotencia por `clientRequestId` + `requestHash`.
3. Recalcular con datos leídos dentro de la transacción; si `calculoHash` difiere → 409 "La quincena cambió, revisa antes de pagar".
4. Validar `montoCaja + montoFuera = neto`, ambos ≥ 0, y `montoCaja ≤ efectivoEnCaja`.
5. Si hay deudas elegidas: registrar el descuento de sueldo (función extraída) con su asignación por documento y sin ticket propio.
6. Si `montoCaja > 0`: crear `RetiroCaja` categoría `sueldo`.
7. Crear `PagoQuincena` con snapshot y encolar comprobante (impresión después del commit, como las liquidaciones).

**Reverso:** revierte la liquidación (si hubo) con el mecanismo existente, anula el retiro (si hubo) igual que la anulación de retiros, y marca el pago `revertido`. Si la caja de ese día ya cerró, el cuadre cerrado se descuadra; es el mismo comportamiento que el dueño ya aceptó para adelantos anulados.

### Interfaz

Admin → Equipo → **Nómina**. Boceto revisado con crítica de diseño: `docs/superpowers/specs/mockups/nomina-quincenal.html`.

- Selector de quincena; tabla de empleados con base, extras, descuentos, deuda, neto y estado (abierta / pagada).
- Detalle de un empleado: sus días con horario vs. real; anotar entrada/salida/falta en un día; historial de correcciones.
- Ficha: sueldo y horario semanal, con "rige desde".
- Pago: ganado (plegable), **qué le descuento** con una fila por deuda (casilla + descontar menos), resumen con lo que queda pendiente, forma de pago Caja / Fuera / Mixto con efectivo disponible, y botón "Pagar $X a <nombre>".

La UI no suma ni resta nada; si necesita un número, la API lo da. Consultar el plugin Modern Web Guidance antes de construir la UI (Node 22 de nvm).

## Restricciones

- Next.js App Router + Prisma + PostgreSQL existentes; migración aditiva con `prisma migrate deploy`, sin `db push` ni reset.
- Todo movimiento de dinero en una sola transacción, con idempotencia, igual que retiros y liquidaciones.
- Registros financieros inmutables: se corrige agregando, nunca editando ni borrando.

## Pruebas

- `lib/nomina.test.ts` (estilo `test:*` existente): bloques de 15 min en ambos sentidos, cruce de medianoche, almuerzo, faltas, día de descanso trabajado, cambio de sueldo a mitad de quincena, ingreso/salida a mitad, quincenas de 13/15/16 días, redondeo, bruto negativo, deuda mayor que el neto.
- Rutas con transacciones simuladas como las existentes: hash desactualizado, caja insuficiente, caja cerrada, reintento idempotente, pago duplicado del mismo periodo, novedad en quincena pagada que aparece como ajuste una sola vez (también tras revertir el pago que lo incluyó), ficha retroactiva rechazada, reverso.
- La ruta de liquidaciones existente sigue pasando sus pruebas tras la extracción.

## Queda al constructor

Nombres exactos de tablas/campos/rutas, forma del JSON de horario, diseño visual dentro del estilo actual, texto del comprobante, cómo se agrupan las pruebas en `package.json`.

## Decisiones del diseñador (revisar)

- Base por días: Σ sueldo_día / (2 × días de la quincena).
- Trabajo en día de descanso = todo extra.
- Bruto negativo bloquea el pago.
- Almuerzo en día de descanso = el más largo de la semana.
- El retiro `sueldo` no genera cargo en la cuenta y no aparece en el formulario de retiros del mesero.
- Comprobante impreso del pago con espacio para firma.
- Vista del empleado en Mis descuentos queda fuera de esta versión.
- Empleados con ficha vigente hoy: el descuento de sueldo suelto se bloquea; solo descuenta el pago de quincena (decidido por el dueño).
- Retiros `sueldo` no se anulan sueltos, solo con el reverso del pago.
- Redondeo una vez por línea total, no por día.
