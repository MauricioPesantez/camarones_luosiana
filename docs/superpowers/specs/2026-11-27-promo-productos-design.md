# Promo por producto (Black Friday) — diseño corto

Aprobado: 2026-11-27.

## Intención

Descuento por producto (25% u otro) en Black Friday. Hoy aplica a los tres tipos de
orden; luego debe poder diferenciarse por tipo (local / para llevar / domicilio) sin
tocar código.

## Metas / no-metas

- Meta: el admin pone un % por tipo de orden en cada producto y una fecha de fin.
- Meta: total, caja, cuadre, tickets y WhatsApp usan el precio con promo sin cambios propios.
- No-meta: tabla de promociones, combos 2x1, reportes de promo (quedan posibles con `precioCarta`).
- Anti-meta: que el mesero vea un total distinto al que cobra el servidor.

## Enfoques considerados

- **Elegido — campos en `Producto` + precio efectivo en `Item`.** Dos puntos del servidor
  leen `producto.precio`; se cambian por un helper. Mínimo código, todo lo demás hereda.
- Tabla `Promocion` aparte: más flexible, más pantallas; sobra para la urgencia.
- Reusar el descuento por orden: choca con el descuento manual del admin y no distingue productos.

## Diseño

- `Producto`: `promoLocal`, `promoParaLlevar`, `promoDomicilio` (`Decimal(5,2)?`, % 0–100,
  null = sin promo en ese tipo) y `promoHasta` (`VarChar(10)?`, `YYYY-MM-DD` en
  America/Guayaquil, inclusive; null = sin fin).
- Helper `precioVigente(producto, tipoOrden, ahora)` en `lib/promo.ts`: precio de carta ×
  (1 − %/100), redondeado a centavos (half-up). Si el día Ecuador > `promoHasta`, precio de carta.
- Servidor: `lib/order-creation.ts` y `app/api/ordenes/[id]/items/route.ts` guardan
  `precioUnitario` = precio vigente y `precioCarta` = precio normal.
- Admin: `FormularioProducto` con 3 % y fecha; validación en `lib/admin-validaciones.ts`.
- Mesero: `CrearOrden` y `EditarOrdenModal` muestran precio vigente y el de carta tachado.

## Reglas (decididas por Claude, aprobadas)

- Descuento manual del admin se calcula sobre el subtotal ya con promo.
- Consumo de empleados no usa promo (`precioEmpleado`).
- Envases y envío no cambian.
- Líneas existentes conservan su precio; líneas nuevas toman el vigente al agregarse.

## Para el implementador

- Orden visual del formulario y estilo del precio tachado.
