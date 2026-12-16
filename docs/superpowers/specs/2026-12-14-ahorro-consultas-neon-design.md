# Ahorro de consultas a Neon — diseño corto

Fecha: 2026-12-14. Estado: acordado en conversación; el punto del agente de impresión queda abierto.

## Por qué

La BD está en Neon gratis. Neon cobra por **tiempo encendido** y apaga la BD tras 5 min sin
consultas. Lo que gasta la cuota es lo que la despierta fuera del horario del local (12:00–22:00,
hora de Ecuador), no el número de consultas dentro del horario: el agente de impresión ya la
mantiene despierta en ese rango.

`pg_stat_statements` (14-dic) confirmó que, dentro de la app, el agente de impresión domina las
llamadas; el resto quedó bajo el top 20. Las filas más altas son monitoreo interno de Neon.

## Objetivo

- Fuera de 12:00–22:00: ninguna llamada automática a la BD.
- Dentro del horario: quitar llamadas que no aportan nada.

No objetivos: cambiar la frecuencia del agente de impresión (punto 6, pendiente de la propuesta del
usuario); tiempo real en cocina (no hay monitor físico todavía).

Anti-objetivo: que un ticket de cocina o una factura se pierdan, o que cerrar caja espere al SRI.

## Decisiones

| #   | Qué              | Decisión                                                                                                                                                                                                                                                           |
| --- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Agente WhatsApp  | El usuario pone `HORARIO=12-22` en su `.env`. Además, `docker-compose.yml` usa `12-22` si falta (red de seguridad).                                                                                                                                                |
| 2   | Pantalla cocina  | Sin consulta cada 30 s y sin conexión en vivo (SSE). Carga al abrir y con un botón "Actualizar". Si la API responde 401, va a `/login`.                                                                                                                            |
| 2   | Pantalla admin   | Sin consulta cada 30 s de órdenes por aprobar. Ya tiene botón "Actualizar".                                                                                                                                                                                        |
| 3   | Barrido SRI      | Mismo barrido ya diseñado (EventBridge → Lambda `barrer` → `/api/facturas/barrido`), pero cada hora de 12:00 a 22:00 (`cron(0 12-22 * * ? *)`, zona `America/Guayaquil`) en lugar de cada 5 min. Al cerrar la caja, el POS dispara el mismo barrido sin esperarlo. |
| 4   | Sesión           | Quitar la escritura de `lastUsedAt` en cada request: nadie lee ese dato. Se conserva la columna.                                                                                                                                                                   |
| 5   | Índices          | `Item(ordenId)` y `Orden(estado, createdAt)`.                                                                                                                                                                                                                      |
| —   | Agente impresión | El usuario ajusta `POLL_ACTIVE_END_HOUR=22` (la hora final no se incluye; con 21 deja de imprimir a las 21:00).                                                                                                                                                    |

## Enfoques considerados

- **Barrido cada 5 min todo el día** (diseño original): despierta la BD justo al ritmo en que Neon
  la apaga; nunca se apagaría. Descartado.
- **Solo al cerrar caja**: un cliente cuya factura falla a las 14:00 espera su correo hasta la noche,
  y si un día no se cierra caja nadie lo recoge. Descartado como único disparo.
- **Cada hora en horario + al cerrar caja** (elegido): dentro del horario no suma tiempo encendida;
  el cierre recoge lo último; si un día se cierra tarde, el primer barrido del día siguiente lo recoge.

- **Cocina: pausar con la pestaña oculta** vs **quitar lo automático**: el usuario eligió quitarlo;
  hoy no hay monitor y la cocina trabaja con el ticket impreso.

## Decisiones del implementador (mías)

- El disparo al cierre usa invocación asíncrona de la Lambda (`InvocationType: 'Event'`): devuelve
  enseguida, reutiliza el permiso IAM que el POS ya tiene para emitir y el bucle de 50 s de `barrer`.
  Si falla, solo se registra en el log; el cierre ya quedó guardado.
- El servidor SSE (`/api/ordenes/events`, `lib/sse.ts`) queda en su lugar sin clientes: sirve cuando
  llegue el monitor de cocina. Sin clientes no consulta la BD.
- En cocina se eliminan el aviso, el sonido y la notificación nativa de nueva orden: dependían de SSE.
