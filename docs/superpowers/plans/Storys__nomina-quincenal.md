# Historias de nómina quincenal

El administrador configura las condiciones de pago de cada empleado, consulta el neto de la quincena y registra el pago con su desglose, la deuda descontada y el importe que salió de caja.

Documentos de referencia. [Plan de nómina](2026-12-01-nomina-quincenal.md) · [Diseño de nómina](../specs/2026-12-01-nomina-quincenal-design.md)

## Decisiones de negocio

- **Día de salida (historia 3).** La fecha de salida es el último día incluido en la nómina. Si la salida es el 10, la quincena se calcula hasta el 10 inclusive.
- **Transición del descuento manual (historia 6).** El flujo manual sigue disponible mientras el empleado no tenga ficha o su primera ficha empiece a regir en el futuro. Desde el día en que la ficha rige, la deuda solo se descuenta al confirmar el pago de quincena. No hay un interruptor de "solo consulta".
- **Pago en orden (historias 6 y 8).** No se puede pagar una quincena si el mismo empleado tiene una anterior sin pagar. Por eso el ajuste tardío siempre cae en la quincena pendiente más próxima después de la original: si corresponde a la primera de diciembre y la segunda sigue pendiente, va en la segunda de diciembre, y enero no se puede pagar antes.
- **Empleado que ya salió (historia 8).** Si le queda un ajuste y no tiene más días contratados, la quincena siguiente a su salida aparece en Nómina con base $0 y solo el ajuste, y se paga como liquidación final.
- **Elegir qué deudas descontar (historia 6b).** Al pagar se ven todos los adelantos, consumos y el saldo de apertura pendientes, marcados por defecto. El administrador puede desmarcar alguno o descontar solo una parte para dejar el resto a la siguiente quincena, a pedido del empleado. Lo no descontado sigue pendiente. Boceto: [nomina-quincenal.html](../specs/mockups/nomina-quincenal.html).
- **Un solo ticket (historia 9).** Al pagar la quincena se imprime solo el comprobante de nómina, que ya muestra la deuda descontada; el descuento interno no imprime el suyo.

## Backlog

1. **Cargar la ficha inicial.** Como administrador, quiero cargar el sueldo y el horario fijo de un empleado, para dejar registradas sus condiciones de pago. [Propuesta de refinamiento](#historia-1-cargar-la-ficha-inicial).
2. **Consultar el neto estimado.** Como administrador, quiero consultar el neto estimado de un empleado con los adelantos y consumos pendientes, para preparar el pago de la quincena. Requiere #1. [Propuesta de refinamiento](#historia-2-consultar-el-neto-estimado).
3. **Registrar cambios de condiciones.** Como administrador, quiero registrar cambios de sueldo, horario o salida con su fecha efectiva, para que el cálculo refleje las condiciones de cada día. Requiere #1. [Propuesta de refinamiento](#historia-3-registrar-cambios-de-condiciones).
4. **Registrar novedades de asistencia.** Como administrador, quiero registrar entradas, salidas o faltas excepcionales y ver su efecto en la quincena, para pagar según el tiempo trabajado. Requiere #2. [Propuesta de refinamiento](#historia-4-registrar-novedades-de-asistencia).
5. **Corregir novedades.** Como administrador, quiero corregir o anular una novedad y consultar su historial, para rectificar errores y saber qué cambió. Requiere #4. [Propuesta de refinamiento](#historia-5-corregir-novedades).
6. **Confirmar el pago de la quincena.** Como administrador, quiero confirmar el pago con su desglose, aplicar el descuento de deuda y registrar cuánto salió de caja y cuánto se pagó por fuera, para conciliar la cuenta del empleado y el cuadre. Requiere #2. [Propuesta de refinamiento](#historia-6-confirmar-el-pago-de-la-quincena).
   6b. **Elegir qué deudas descontar.** Como administrador, quiero ver al pagar cada adelanto y consumo pendiente ya marcado y poder desmarcarlo o descontar solo una parte, para dejar deuda para la siguiente quincena cuando el empleado lo pide. Requiere #6. [Propuesta de refinamiento](#historia-6b-elegir-qué-deudas-descontar).
7. **Revertir un pago.** Como administrador, quiero revertir un pago con un motivo y volver a liquidar la quincena, para corregir el pago, la cuenta del empleado y el cuadre. Requiere #6. [Propuesta de refinamiento](#historia-7-revertir-un-pago).
8. **Aplicar un ajuste tardío.** Como administrador, quiero que una novedad tardía se aplique a la quincena posterior pendiente más próxima, para liquidar la diferencia y conservar el pago original. Requiere #4 y #6. [Propuesta de refinamiento](#historia-8-aplicar-un-ajuste-tardío).
9. **Obtener el comprobante de pago.** Como administrador, quiero obtener un comprobante impreso del pago con espacio para firma, para dejar constancia de lo entregado. Requiere #6. [Propuesta de refinamiento](#historia-9-obtener-el-comprobante-de-pago).

## Historia 1. Cargar la ficha inicial

**Estado de la propuesta** — Pendiente de aprobación.

### Historia

Como administrador, quiero cargar el sueldo y el horario fijo de un empleado, para dejar registradas sus condiciones de pago.

### Criterios de aceptación

- [ ] Dado un administrador y un empleado existente, cuando guarda su ficha inicial con un sueldo mensual válido, una fecha de vigencia y los siete días de su horario semanal como laborables (entrada, salida y almuerzo) o de descanso, entonces puede volver a abrir la ficha y consultar los datos guardados.
- [ ] Dado un administrador con una ficha por guardar, cuando ingresa un sueldo, una fecha o una hora no válidos, o una semana sin días laborables, entonces ve qué debe corregir y la ficha queda sin guardar.
- [ ] Dada una persona sin sesión de administrador, cuando intenta consultar o registrar una ficha de nómina, entonces se deniega el acceso a sus datos.

### Plan

- Incorporar la ficha inicial en Empleados → Nómina (`/admin/nomina`) para seleccionar a una persona del equipo existente.
- Validar el sueldo, la fecha de vigencia, el horario semanal y los permisos de consulta y registro.
- Guardar la ficha asociada al empleado y mostrarla al volver a abrir su registro.

### Fuera de alcance

- Consulta del neto estimado (historia 2).
- Cambios posteriores de sueldo, horario o salida (historia 3).
- Novedades de asistencia, pagos, reversos, ajustes y comprobantes (historias 4 a 9).

## Historia 2. Consultar el neto estimado

**Estado de la propuesta** — Pendiente de aprobación.

### Historia

Como administrador, quiero consultar el neto estimado de un empleado con los adelantos y consumos pendientes, para preparar el pago de la quincena.

### Criterios de aceptación

- [ ] Dado un administrador con empleados que tienen ficha de nómina, cuando abre Nómina, entonces ve la quincena actual y puede cambiar a la anterior o siguiente. Para la quincena elegida ve, por empleado, lo ganado, la deuda que se propone descontar y el neto estimado, más los totales de la quincena (por pagar, pagados y deuda que queda). La base es la mitad del sueldo mensual para una quincena completa y se prorratea si la ficha empieza a regir durante el período.
- [ ] Dado un empleado con adelantos o consumos registrados en su estado de cuenta, cuando el administrador consulta de nuevo la quincena, entonces la estimación refleja el saldo actualizado. El descuento se limita a lo ganado en la quincena (base + extras − descuentos ± ajustes; en esta historia, la base): la propuesta descuenta los documentos completos del más antiguo al más nuevo hasta cubrirlo (el que no entra completo, parcial) y el resto queda pendiente; si la deuda cubre todo lo ganado, el neto es $0. Si hay saldo a favor, el descuento es $0. La consulta es de solo lectura.
- [ ] Dada una persona sin sesión de administrador, cuando intenta consultar la nómina, entonces se deniega el acceso a los importes de los empleados.

### Plan

- Agregar el selector de quincena y usar la fecha local de Ecuador para abrir la quincena actual.
- Usar la ficha inicial y el estado de cuenta existente para calcular en el servidor la base, el descuento previsto y el neto de cada empleado.
- Mostrar los importes como estimación en una vista de solo lectura para administradores.
- Verificar una quincena completa, una ficha que empieza a mitad del período, una deuda mayor a la base y un saldo a favor.

### Fuera de alcance

- Cambios posteriores de sueldo, horario o salida (historia 3).
- Cálculo a partir de novedades y ajustes de quincenas anteriores (historias 4, 5 y 8).
- Aplicación del descuento, confirmación del pago, reverso y comprobante (historias 6, 7 y 9).

## Historia 3. Registrar cambios de condiciones

**Estado de la propuesta** — Pendiente de aprobación.

### Historia

Como administrador, quiero registrar cambios de sueldo, horario o salida con su fecha efectiva, para que el cálculo refleje las condiciones de cada día.

### Criterios de aceptación

- [ ] Dado un empleado con ficha de nómina, cuando el administrador guarda un cambio de sueldo u horario, entonces la quincena usa la ficha anterior hasta el día previo a la vigencia y la nueva desde la fecha indicada. Si cambia el sueldo dentro de la quincena, la base se prorratea según el sueldo vigente en cada tramo.
- [ ] Dado un empleado que sale durante una quincena abierta, cuando el administrador registra su último día trabajado, entonces el cálculo incluye ese día y excluye los días posteriores.
- [ ] Dado un empleado con una quincena ya pagada, cuando el administrador intenta registrar un cambio con vigencia hasta el último día de esa quincena o antes, entonces ve por qué se rechaza y el cálculo pagado se conserva.

### Plan

- Ampliar la ficha para registrar cambios fechados de sueldo, horario y salida.
- Conservar las condiciones anteriores y elegir las vigentes para cada día al calcular la base y el horario aplicable.
- Validar la fecha efectiva antes de guardar cuando ya hay una quincena pagada.
- Verificar un cambio de sueldo a mitad de período, la inclusión del último día y el rechazo de una fecha que afecte un pago confirmado.

### Fuera de alcance

- Novedades y correcciones de asistencia (historias 4 y 5).
- Ajustes a partir de novedades tardías (historia 8).

## Historia 4. Registrar novedades de asistencia

**Estado de la propuesta** — Pendiente de aprobación.

### Historia

Como administrador, quiero registrar entradas, salidas o faltas excepcionales y ver su efecto en la quincena, para pagar según el tiempo trabajado.

### Criterios de aceptación

- [ ] Dado un día laborable de una quincena abierta, cuando el administrador registra la entrada real, la salida real o ambas, entonces ve el horario previsto, el registrado y su efecto en el neto. Las horas omitidas toman el valor previsto. Se descuenta el almuerzo y la diferencia cuenta en bloques completos de 15 minutos al valor de la hora normal.
- [ ] Dado un día cubierto por la ficha vigente, cuando el administrador registra una falta en día laborable, una jornada en descanso con entrada y salida o un turno que cruza medianoche, entonces el detalle descuenta un día de sueldo por la falta, cuenta como extra el tiempo en descanso después del almuerzo o imputa el turno nocturno al día en que empezó, según corresponda.
- [ ] Dada una novedad para una fecha futura, un día sin ficha activa, una falta en descanso, una jornada de descanso sin ambas horas o un horario que deja cero horas trabajadas o menos, o más de 16, cuando el administrador intenta guardarla, entonces ve el motivo del rechazo y la quincena conserva su cálculo anterior.

### Plan

- Mostrar en el detalle de la quincena los días y su horario previsto, con la opción de registrar una excepción.
- Validar la fecha y la novedad contra la ficha que rige ese día.
- Calcular extras, tiempo descontado y faltas en el servidor y refrescar el detalle y el neto de la quincena abierta.
- Verificar los límites de 15 minutos y el cruce de medianoche. En el ejemplo del plan, un turno de 18:00 a 02:00 que termina a las 03:15 suma 75 minutos extra.

### Fuera de alcance

- Historial, corrección y anulación de novedades (historia 5).
- Efecto de las novedades en quincenas ya pagadas (historia 8).

### Decidido

- Cuando se trabaja en día de descanso se resta el almuerzo más largo de los días laborables del horario.

## Historia 5. Corregir novedades

**Estado de la propuesta** — Pendiente de aprobación.

### Historia

Como administrador, quiero corregir o anular una novedad y consultar su historial, para rectificar errores y saber qué cambió.

### Criterios de aceptación

- [ ] Dada una novedad registrada en una quincena abierta, cuando el administrador la corrige, entonces el detalle y el neto reflejan la corrección y la novedad anterior sigue visible en el historial del día.
- [ ] Dada una novedad vigente en una quincena abierta, cuando el administrador la anula, entonces el cálculo vuelve a usar el horario previsto y el historial conserva la novedad y su anulación.
- [ ] Dado un día con varias modificaciones, cuando el administrador consulta su historial, entonces puede ver el orden, el tipo y el autor de cada registro e identificar la novedad que rige para el cálculo, si la hay.

### Plan

- Incorporar las acciones de corregir y anular en el detalle del día.
- Validar la corrección con las reglas del registro inicial y conservar cada cambio con su autor.
- Aplicar la última novedad vigente al recalcular y volver al horario previsto después de una anulación.
- Mostrar el historial junto con el resultado actualizado de la quincena abierta.

### Fuera de alcance

- Aplicación de correcciones tardías como ajustes de nómina (historia 8).

## Historia 6. Confirmar el pago de la quincena

**Estado de la propuesta** — Pendiente de aprobación.

### Historia

Como administrador, quiero confirmar el pago con su desglose, aplicar el descuento de deuda y registrar cuánto salió de caja y cuánto se pagó por fuera, para conciliar la cuenta del empleado y el cuadre.

### Criterios de aceptación

- [ ] Dada una quincena pendiente que llegó a su último día, cuando el administrador confirma importes válidos que suman el neto, entonces la quincena queda pagada con un desglose fijo, la cuenta refleja la deuda descontada (por defecto, la propuesta del servidor; la selección se cubre en la historia 6b) y el cuadre registra únicamente el efectivo entregado desde caja como pago de sueldo. Se admite pagar todo por fuera con la caja cerrada y confirmar $0 si la deuda absorbió el importe a pagar. La deuda que exceda el descuento queda pendiente.
- [ ] Dada una confirmación anticipada, una quincena anterior del mismo empleado sin pagar, un cálculo que cambió, un bruto negativo, un reparto que no suma el neto o un retiro solicitado con la caja cerrada o sin efectivo suficiente, cuando el administrador confirma, entonces ve el motivo y el pago, la cuenta y el cuadre siguen sin cambios. Si repite una confirmación exitosa, los registros financieros se contabilizan una sola vez.
- [ ] Dado un empleado con ficha, cuando el administrador intenta aplicar un descuento manual, entonces puede seguir usando ese flujo mientras la ficha empiece a regir en el futuro. Desde el día en que la ficha rige, ve que la deuda se descuenta al confirmar la quincena.

### Plan

- Mostrar el desglose, el efectivo disponible y los importes de caja y fuera de caja al confirmar el pago.
- Recalcular y validar los importes al confirmar, incluyendo la fecha, la disponibilidad de caja y los cambios desde la última consulta.
- Registrar juntos el pago, el descuento de deuda y la salida de efectivo. Usar el desglose confirmado para las consultas posteriores.
- Vincular el bloqueo del descuento manual con la vigencia de la ficha.
- Rechazar el pago si hay una quincena anterior del mismo empleado sin pagar.
- Verificar el pago mixto, el pago fuera de caja, el neto de $0 y los reintentos sin duplicar movimientos.

### Fuera de alcance

- Reverso, ajustes por novedades tardías e impresión (historias 7 a 9).

## Historia 6b. Elegir qué deudas descontar

**Estado de la propuesta** — Pendiente de aprobación.

### Historia

Como administrador, quiero ver al pagar cada adelanto y consumo pendiente ya marcado y poder desmarcarlo o descontar solo una parte, para dejar deuda para la siguiente quincena cuando el empleado lo pide.

### Criterios de aceptación

- [ ] Dado un empleado con adelantos, consumos o saldo de apertura pendientes, cuando el administrador abre el pago, entonces ve una fila por documento con tipo, descripción, fecha y lo que queda de él, marcada según la propuesta del servidor, y el total "N de M · pendiente total $X".
- [ ] Dado el pago abierto, cuando el administrador desmarca un documento o descuenta solo una parte ("Descontar menos"), entonces el descuento, lo que "queda pendiente para la próxima" y el monto a pagar se actualizan con importes calculados por el servidor. Ejemplo: deuda de $150 con un adelanto de $100 y consumos de $50; desmarcar los consumos descuenta $100 y deja $50 pendientes.
- [ ] Dada una selección confirmada, cuando el administrador consulta la quincena siguiente, entonces lo no descontado aparece pendiente con su monto restante, y lo descontado ya no aparece.
- [ ] Dada una selección que supera lo ganado, un monto parcial mayor que lo que queda de ese documento o un documento que cambió desde que se abrió el pago (por ejemplo, un consumo corregido), cuando el administrador confirma, entonces ve el motivo y no se registra nada.
- [ ] Dado un pago revertido, cuando el administrador vuelve a abrir el pago, entonces los documentos que ese pago había descontado vuelven a estar pendientes con su monto anterior.

### Plan

- Reconstruir en el servidor cuánto queda de cada adelanto, consumo y apertura, respetando reversos y descuentos anteriores (los manuales cubren primero lo más antiguo).
- Guardar en cada descuento de Nómina qué se descontó de cada documento.
- Previsualizar en el servidor cada cambio de selección; la pantalla no hace cuentas.
- Mostrar en el comprobante cada documento descontado y lo que queda pendiente.

### Fuera de alcance

- Elegir deudas en el descuento manual de empleados sin nómina (sigue descontando lo más antiguo primero).
- Cuotas automáticas (por ejemplo, "descontar $50 cada quincena").

## Historia 7. Revertir un pago

**Estado de la propuesta** — Pendiente de aprobación.

### Historia

Como administrador, quiero revertir un pago con un motivo y volver a liquidar la quincena, para corregir el pago, la cuenta del empleado y el cuadre.

### Criterios de aceptación

- [ ] Dado un pago confirmado, cuando el administrador lo revierte con un motivo, entonces el historial conserva el pago como revertido, la cuenta recupera el importe descontado si lo hubo, el retiro de sueldo queda anulado si existió y la quincena vuelve a estar disponible para liquidar.
- [ ] Dado un pago que usó efectivo de una caja ya cerrada, cuando el administrador lo revierte, entonces el cuadre del día de origen refleja la anulación y puede mostrar una diferencia en ese cierre.
- [ ] Dado un reverso sin motivo, un pago ya revertido o el intento de anular por separado un retiro o descuento asociado, cuando el administrador solicita esa operación, entonces ve el motivo del rechazo y la cuenta y el cuadre conservan sus importes.

### Plan

- Ofrecer la acción de reverso desde el pago y solicitar el motivo.
- Registrar el reverso y sus efectos sobre la cuenta y la caja juntos, conservando el historial del pago.
- Bloquear la anulación independiente de los movimientos que pertenecen al pago de nómina.
- Verificar el caso con caja cerrada, el reintento y la posibilidad de pagar nuevamente la quincena.

### Fuera de alcance

- Reposición de los ajustes incluidos en un pago revertido (historia 8).
- Gestión del comprobante impreso (historia 9).

## Historia 8. Aplicar un ajuste tardío

**Estado de la propuesta** — Pendiente de aprobación.

### Historia

Como administrador, quiero que una novedad tardía se aplique a la quincena posterior pendiente más próxima, para liquidar la diferencia y conservar el pago original.

### Criterios de aceptación

- [ ] Dada una quincena pagada, cuando el administrador registra, corrige o anula una novedad de ese período, entonces ve un aviso sobre el ajuste. El pago original conserva su desglose y cualquier diferencia aparece identificada con su período de origen.
- [ ] Dadas varias quincenas posteriores pendientes, cuando el administrador revisa en cuál se aplicará la diferencia, entonces la ve en la más próxima por fecha, y el sistema no deja confirmar un período más lejano antes que ese.
- [ ] Dado un ajuste incluido en un pago, cuando el administrador vuelve a consultar la nómina, entonces el importe ya liquidado no se repite. Si corrige de nuevo la novedad, solo queda la diferencia adicional. Si revierte el pago receptor, el importe de ese ajuste vuelve a quedar pendiente.
- [ ] Dado un ajuste ya pagado en una quincena posterior, cuando el administrador revierte y vuelve a pagar la quincena original (que ya incluye la novedad), entonces la siguiente quincena muestra el mismo importe como ajuste negativo, identificado como "ya pagado en <período>", para que no se pague dos veces.
- [ ] Dado un empleado que ya salió y tiene un ajuste pendiente, cuando el administrador abre la quincena siguiente a su salida, entonces lo ve con base $0 y solo el ajuste, y puede pagarlo como liquidación final.

### Plan

- Habilitar el registro y la corrección de novedades de un período pagado, con un aviso sobre su efecto.
- Calcular la diferencia entre lo pagado y las novedades vigentes, descontar ajustes ya liquidados y asignar el importe pendiente por orden de fechas.
- Mostrar el importe y su período de origen en el desglose receptor y conservarlo al confirmar el pago.
- Verificar un pago fuera de orden y el efecto de revertir el pago que recibió el ajuste.

### Fuera de alcance

- Cambios retroactivos de sueldo u horario en períodos pagados (historia 3).

### Decidido

- Revertir y volver a pagar la quincena de origen genera un ajuste negativo por lo ya pagado (ver criterios).
- El ajuste de un empleado que salió se paga como liquidación final en la quincena siguiente a su salida.

## Historia 9. Obtener el comprobante de pago

**Estado de la propuesta** — Pendiente de aprobación.

### Historia

Como administrador, quiero obtener un comprobante impreso del pago con espacio para firma, para dejar constancia de lo entregado.

### Criterios de aceptación

- [ ] Dada una quincena confirmada, cuando se emite el comprobante, entonces el documento identifica al empleado y el período, muestra los importes del pago confirmado con su desglose de caja y fuera de caja, y deja un espacio para la firma.
- [ ] Dado un pago ya confirmado cuyo comprobante se generó, cuando el administrador vuelve a enviar la misma confirmación, entonces sigue habiendo un solo comprobante de nómina para ese pago.
- [ ] Dado un pago que descontó deuda, cuando se emite su comprobante, entonces sale un solo ticket (el de nómina) y no uno aparte del descuento de sueldo.
- [ ] Dada una impresión pendiente, cuando el pago se revierte antes de imprimirse, entonces se cancela la impresión pendiente correspondiente a ese pago.

### Plan

- Preparar el comprobante con el desglose guardado al confirmar e incluir base, extras, tiempo descontado, faltas, ajustes, cada deuda descontada con su fecha, lo que queda pendiente, neto y reparto cuando correspondan.
- Reutilizar el flujo de impresión de empleados para emitir el comprobante después de guardar el pago.
- Asociar el comprobante al pago para evitar duplicados por reintentos y descartar impresiones pendientes al revertirlo.
- Verificar el ticket con el formato de la impresora y revisar los casos de reintento y reverso antes de imprimir.

### Fuera de alcance

- Reimpresión manual y comprobante separado del reverso.

### Decidido

- Se imprime solo el comprobante de nómina; el descuento de deuda creado dentro del pago no encola su propio ticket.
