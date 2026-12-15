# Adelanto a empleado por transferencia — diseño corto

## Por qué

Un adelanto puede salir de la caja (efectivo) o del banco (transferencia). Hoy todo
`RetiroCaja` se trata como efectivo: un adelanto por transferencia, si se registra,
descuadra la caja; si no se registra, la deuda del empleado no existe.

## Objetivo

- Cada adelanto lleva su método: `efectivo` o `transferencia`.
- Efectivo: igual que hoy (lo registra el mesero, resta de la caja).
- Transferencia: lo registra **solo el admin**, carga la deuda al empleado, **no** resta de la caja y
  se ve en la sección del banco del cuadre.
- Solo de aquí en adelante: los registros existentes quedan como `efectivo` sin migrar datos.

## No objetivos

- Foto/archivo del comprobante bancario.
- Adelanto en efectivo registrado por el admin.
- Cambiar el método de un adelanto ya registrado (se anula y se registra de nuevo).
- Mover el "fuera de caja" de la nómina (`PagoQuincena.montoFuera`) a este modelo.

## Enfoques considerados

- **A (elegido): campo `metodoPago` en `RetiroCaja`.** Reutiliza deuda, anulación con reverso,
  comprobante impreso e idempotencia. Costo: los lugares que suman retiros filtran por efectivo.
- B: movimiento `ADELANTO` directo en la cuenta, sin retiro. Descartado: el dinero que sale del banco
  no queda en ningún cuadre, y hay que rehacer anulación y el motivo que lee la nómina.
- C: tabla nueva. Descartado: duplica todo lo de A sin ganar nada.

## Diseño

**Datos.** `RetiroCaja.metodoPago String @default("efectivo")` — `"efectivo" | "transferencia"`.
Migración solo agrega la columna.

**API `POST /api/retiros`.** Acepta `metodoPago` (opcional, default `efectivo`).

- Mesero: solo `efectivo` (cualquier categoría, como hoy).
- Admin: solo categoría `adelanto` con `transferencia`.
- Transferencia no exige caja abierta ni toma el candado de caja (no toca efectivo).
- La comparación de idempotencia incluye `metodoPago`.

**Cálculo (`calcularResumenCuadre`).** `retirosEfectivo`/`cantidadRetiros` solo cuentan
`efectivo`. Nuevos: `adelantosTransferencia` (monto) y `cantidadAdelantosTransferencia`.
Como el efectivo disponible de la nómina y el cierre usan este cálculo, quedan corregidos solos.

**Pantallas y salidas.**

- Admin → cuenta del empleado: formulario "Registrar adelanto por transferencia" (monto, motivo),
  junto a "Registrar descuento de sueldo".
- Cierre de caja: lista de retiros marca "Transferencia" en esos adelantos; sección banco agrega
  el renglón informativo "Salió del banco: adelantos por transferencia" (no cambia "Total en el banco",
  que es lo que entró).
- Corte de turno (`GET /api/caja/corte`): solo salidas en efectivo.
- Resumen de cierre (WhatsApp): "Salidas de caja" solo efectivo; línea aparte para transferencias.
- Comprobante impreso: "Método: Transferencia" y "MONTO TRANSFERIDO"; mismas firmas.

## Decisiones tomadas por mí (revisar)

1. Transferencia no requiere caja abierta: no toca el efectivo. Aparece en el cuadre del día en que se registra.
2. El renglón del banco es informativo y no resta de "Total en el banco".
3. El comprobante se imprime en el local igual que hoy, para que el empleado firme.

## Pruebas

- `lib/cuadre.test.ts`: transferencia no resta efectivo y se suma aparte; anulada no cuenta.
- `lib/retiros-validaciones.test.ts`: método inválido, mesero con transferencia, admin con efectivo
  u otra categoría.
- `lib/resumen-cierre.test.ts` y comprobante: texto del método.
