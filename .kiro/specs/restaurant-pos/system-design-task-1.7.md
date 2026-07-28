# Diseño de sistema — Tarea 1.7: máquina de estados dependiente del canal

**Requisitos:** R4.6, R6.4, R6.9, R6.10, R9.2, R9.6, R9.7, R24
**Rama:** `feature/update-all` · **Fase:** 1 (paridad operativa)
**Reemplaza:** el rol `digital` y la pantalla `/digital` de producción

---

## 1. Requisitos

### Funcionales

1. `CobrarOrden` acepta órdenes `DELIVERY` y `RETIRAR` desde `ENVIADA_A_COCINA` en adelante (R9.6).
2. Una orden cobrada antes de estar lista **permanece en la cola del KDS** hasta marcarse `LISTA` (R9.7).
3. `LISTA` deja de tener un solo sucesor: el destino depende del canal.
4. `EN_CAMINO` es un estado nuevo, alcanzable solo en `DELIVERY`.
5. `SALON` pierde `ENTREGADA` y cobra directamente desde `LISTA`.
6. Nombre de cliente obligatorio en `RETIRAR` y `DELIVERY` (R4.6).
7. El running tab (R5.5) se muda del autolazo muerto `ENTREGADA → ENTREGADA` a `LISTA ⟲ EN_PREPARACION`, solo en `SALON` y sin razón obligatoria.
8. Toda arista nueva tiene un control en la interfaz (R6.9).

### No funcionales

- Sin migración de datos: el lanzamiento de V2 parte de base limpia. La migración Prisma es **aditiva** (un valor de enum, una columna nulable).
- El servidor sigue siendo la autoridad: cada regla de canal tiene espejo en cliente solo para UX inmediata.
- Contraste AA (4.5:1 texto, 3:1 no-texto) verificado por prueba para todo token nuevo, en ambos temas.

### Restricciones

- Una persona, sin ventana de mantenimiento: los cambios entran en una rama que ya está en verde (538 pruebas).
- `Order.TRANSICIONES` lo consumen `transicionarA`, `puedeTransicionarA`, `esTerminal`, `transicionesDesde` y —derivada de este último— la prueba de contrato de 0.3.

---

## 2. Decisión de diseño central: el cobro deja de ser un estado

El requisito R9.7 es incompatible con el modelo actual. Hoy "cobrar" **es** la transición a `COBRADA`; si una orden `DELIVERY` se cobra en `ENVIADA_A_COCINA`, su estado pasa a `COBRADA` y desaparece de la cola de cocina, que es exactamente lo que R9.7 prohíbe.

### Opciones

| Opción | Cómo | Por qué no / por qué sí |
|---|---|---|
| **A. Estado `COBRADA` alcanzable desde cocina y de vuelta** | Aristas `COBRADA → EN_PREPARACION`, `COBRADA → LISTA` | Rompe la semántica de `COBRADA` (el cierre de caja transiciona `COBRADA → CERRADA`: cerraría órdenes que siguen en la plancha). Multiplica aristas. **Descartada.** |
| **B. Bandera `pagada` ortogonal al estado** *(elegida)* | El pago es un hecho (`metodoPago ≠ null`), no un estado. `COBRADA` pasa a significar "ciclo terminado y pagado" | El estado sigue describiendo dónde está la comida; el pago describe si entró el dinero. Son dos ejes distintos y el requisito los separa explícitamente |
| **C. Estado `PAGADA_EN_PRODUCCION` paralelo** | Un estado más por cada estado de cocina | Duplica la máquina. **Descartada.** |

### Consecuencia de B

`registrarCobro` se parte en dos hechos que ocurren en el mismo acto:

1. **Registrar el pago** — asienta `metodoPago`, `comprobanteUrl` y los `MovimientoCaja`. No toca el estado.
2. **Cerrar el ciclo** — transición a `COBRADA`, y solo cuando la orden ya llegó al último paso de su canal.

Si el pago llega cuando la orden ya está en su último paso (`SALON` en `LISTA`, `RETIRAR`/`DELIVERY` en `ENTREGADA`), los dos hechos ocurren juntos y nada cambia respecto de hoy. Si llega antes, el paso 2 se difiere: lo ejecuta la **entrega**, en su misma transacción, encadenando `→ ENTREGADA → COBRADA`.

**Por qué el cierre tiene que ser automático:** una orden pagada por anticipado que se quedara en `ENTREGADA` nunca sería `COBRADA`, y el cierre de caja (`cobradas() → CERRADA`) no la vería jamás. Quedaría en `activas()` para siempre y en la lista de cobrables como si debiera dinero.

---

## 3. Máquina de estados

```
                            ┌─────────────────────────────┐
  ABIERTA ──────────────────┤                             │
  PENDIENTE_APROBACION ─────┤  ENVIADA_A_COCINA           │
                            └──────────┬──────────────────┘
                                       ▼
                                EN_PREPARACION
                                       ▼
                                    LISTA
                                       │
        ┌──────────────────────────────┼──────────────────────────────┐
        │ SALON                        │ RETIRAR                      │ DELIVERY
        ▼                              ▼                              ▼
     COBRADA                      ENTREGADA                       EN_CAMINO
                                       ▼                              ▼
                                    COBRADA                       ENTREGADA
                                                                      ▼
                                                                   COBRADA

  LISTA ⟲ EN_PREPARACION  (R6.10 — la orden recibió ítems nuevos; running tab en SALON)
  COBRADA → CERRADA       (cierre de caja, R6.6)
  * → CANCELADA           (sin cambios en esta tarea; 1.9 añade las que faltan)
```

**Estructura de la tabla.** `TRANSICIONES` pasa de `Record<OrderStatus, OrderStatus[]>` a
`Record<OrderChannel, Record<OrderStatus, readonly OrderStatus[]>>`, compuesta de un tronco común
(idéntico en los tres canales) más la **ruta de entrega**, que es lo único que varía:

| Canal | `LISTA →` | `EN_CAMINO →` | `ENTREGADA →` |
|---|---|---|---|
| `SALON` | `COBRADA`, `EN_PREPARACION` | — (inalcanzable) | — (inalcanzable) |
| `RETIRAR` | `ENTREGADA`, `EN_PREPARACION` | — (inalcanzable) | `COBRADA` |
| `DELIVERY` | `EN_CAMINO`, `EN_PREPARACION` | `ENTREGADA` | `COBRADA` |

Los estados inalcanzables por canal quedan con lista vacía en vez de omitirse: el `Record` exhaustivo obliga a decidir qué hace **cada** estado en **cada** canal, y un estado nuevo no compila hasta que las tres rutas lo contemplan.

**Trade-off aceptado:** `esTerminal()` devuelve `true` para `SALON`+`ENTREGADA`, un par que la máquina no puede producir. Es coherente ("desde aquí no hay salida") y no afecta a ninguna orden alcanzable. La alternativa —modelar "inalcanzable" como un tercer valor— añade un concepto al dominio para describir estados que no existen.

**Riesgo asumido:** una orden `SALON` que ya estuviera en `ENTREGADA` antes de este cambio queda sin salida. No hay ninguna (base limpia, decisión de alcance de V2); si apareciera, 1.9 le da `ENTREGADA → CANCELADA`.

---

## 4. Modelo de datos

```prisma
enum OrderStatus { ... LISTA  EN_CAMINO  ENTREGADA ... }   // valor nuevo

model Order {
  listaEn  DateTime?   // momento en que se marcó LISTA (R6.3)
}
```

Migración `20260728000000_canal_estados`: `ALTER TYPE ... ADD VALUE 'EN_CAMINO'` + `ADD COLUMN "listaEn"`. Aditiva, sin backfill.

**Qué no se añade:**

- **Ninguna columna para "pagada".** `metodoPago` ya es `null` hasta el cobro y no vuelve a serlo: `pagada ≡ metodoPago !== null`. Una columna booleana sería estado redundante que se puede desincronizar del método de pago y del `MovimientoCaja`.
- **Ninguna columna `cobradaEn`.** El instante del cobro ya está en el `MovimientoCaja` y en el `OrdenEvento` de tipo `COBRO`, ambos con autor.

**Por qué sí `listaEn`.** "Lista hace N min" es la compensación por quitarle a salón el estado `ENTREGADA` (§6). No se puede derivar de `enviadaACocinaEn + minutosEstimados`: eso da el momento en que la orden *debía* estar lista, no aquel en que lo estuvo — y en la orden retrasada, que es justo la que importa, los dos valores difieren en lo que se quiere medir. Se estampa igual que `enviadaACocinaEn` (R24.7): dentro de la transición, nunca desde `updatedAt`.

---

## 5. Capa de dominio

```ts
// Order
get pagada(): boolean                       // metodoPago !== null
get listaEn(): Date | null
esCobrable(): boolean                       // canal × estado × !pagada
registrarPago(metodo, comprobanteUrl): void // asienta el pago; cierra el ciclo si el canal ya lo permite
cerrarCicloPagado(): void                   // → COBRADA; exige pagada
registrarListo(cuando: Date): void          // transiciona a LISTA y estampa listaEn
static transicionesDesde(canal, estado): readonly OrderStatus[]
```

`ESTADOS_COBRABLES` por canal:

| Canal | Estados cobrables | Requisito |
|---|---|---|
| `SALON` | `LISTA` | R9.2 (reescrito: era `ENTREGADA`) |
| `RETIRAR`, `DELIVERY` | `ENVIADA_A_COCINA`, `EN_PREPARACION`, `LISTA`, `EN_CAMINO`, `ENTREGADA` | R9.6 |

`PENDIENTE_APROBACION` no es cobrable en ningún canal: esa orden todavía no comprometió stock y puede ser rechazada (R21).

**`registrarPago` no transiciona por su cuenta.** Consulta la máquina: si `COBRADA` es alcanzable desde el estado actual del canal, cierra; si no, deja el estado intacto. Un solo método hace lo correcto en los dos escenarios y ningún caso de uso tiene que saber cuál está viviendo.

---

## 6. Casos de uso

| Caso de uso | Cambio |
|---|---|
| `CobrarOrden` | La guarda `estado !== ENTREGADA` se sustituye por `order.esCobrable()` (canal × estado). La idempotencia pasa a mirar `order.pagada`, no `estado === COBRADA`: una orden `DELIVERY` pagada en cocina sigue sin estar `COBRADA` y debe rechazar un segundo cobro |
| `EntregarOrden` | Descripción de historial por canal; encadena `→ COBRADA` en la misma transacción cuando la orden ya venía pagada |
| `DespacharOrden` *(nuevo)* | `LISTA → EN_CAMINO`. Solo prospera en `DELIVERY`: la máquina lo hace cumplir, el caso de uso no repite la regla |
| `MarcarOrdenLista` | Estampa `listaEn` dentro de la transición (hook `transicionar`, el mismo que 1.5 introdujo para el estimado) |
| `AgregarItemAOrden` | Estados permitidos: `ABIERTA` + `LISTA` **solo en `SALON`**. Al agregar en `LISTA` devuelve la orden a `EN_PREPARACION` (R6.10) y emite su `CAMBIO_ESTADO`. `ENTREGADA` sale de la lista |
| `CambiarItemDeOrden` | Mismo criterio que el anterior |
| `CrearOrden`, `CrearOrdenConItems` | Nombre de cliente obligatorio en `RETIRAR` y `DELIVERY` (R4.6) |

**`transicionarConHistorial` gana dos costuras** (`destino` y `descripcion` admiten función de la orden; `encadenada` describe una segunda transición condicional). Sin la primera, el texto del historial no puede depender del canal —el caso de uso no tiene la orden cargada—; sin la segunda, el cierre del ciclo pagado necesitaría una segunda transacción y podría quedar a medias. Las dos transiciones encadenadas emiten **dos eventos**: la línea de tiempo cuenta que la orden se entregó y que con eso se cerró, que es lo que pasó.

### API HTTP

| Método | Ruta | Transición |
|---|---|---|
| `POST` | `/api/orders/[id]/en-camino` *(nueva)* | `LISTA → EN_CAMINO` |
| `POST` | `/api/orders/[id]/entregar` | `LISTA → ENTREGADA` (retirar) · `EN_CAMINO → ENTREGADA` (delivery) · encadena `→ COBRADA` si venía pagada |
| `POST` | `/api/orders/[id]/cobrar` | Registra el pago; cierra el ciclo si el canal lo permite |

La ruta nueva reutiliza `ejecutarTransicion`: mismo contrato HTTP, misma traducción de `ORDER_TRANSICION_INVALIDA` a 422.

---

## 7. Interfaz y sistema de diseño

### 7.1 Token nuevo: `--transito`

`EN_CAMINO` necesita un tono propio. Los candidatos existentes fallan:

| Token | Ya significa | Por qué no |
|---|---|---|
| `primary` | "Nueva", "tiene nota", "aprobada sin stock", tono `atencion` | Cuarto significado en las mismas pantallas |
| `warning` (ámbar) | "Por salir" en el semáforo de cocina | Dos significados de urgencia distintos en la misma sesión de trabajo |
| `success` (verde) | "A tiempo" | Idem |
| `muted` | `cerrado` | El pedido en la calle es lo contrario de cerrado |

Se añade `--transito` / `--transito-foreground`: **azul**, el único hueco de la paleta. No participa de la rampa verde→ámbar→naranja→rojo del semáforo, así que no puede leerse como un nivel de urgencia, y azul-en-movimiento es la convención de cualquier app de reparto.

Obligaciones (las mismas que la escala de 1.5, verificadas por `urgencia.contrast.test.ts`, que lee `globals.css` y mide):

- relleno con texto encima ≥ 4.5:1 contra `--transito-foreground` (AA 1.4.3), en ambos temas
- relleno ≥ 3:1 contra `--muted` (AA 1.4.11), por si el tono viste una barra

### 7.2 Componentes tocados

| Componente | Cambio | Estados |
|---|---|---|
| `EstadoBadge` / `estadoOrden.ts` | Etiqueta "En camino" y tono `transito` | El `Record<OrderStatus, …>` exhaustivo obliga a los dos |
| `OrdenesActivasList` | Acción por canal; "Lista hace N min" | `SALON`+`LISTA` → sin acción, con el tiempo · `RETIRAR`+`LISTA` → "Entregar" · `DELIVERY`+`LISTA` → "Marcar en camino" · `DELIVERY`+`EN_CAMINO` → "Entregar" |
| `OrderCard` (KDS) | Distintivo "Pagada" (R9.7) | Contorno `success`, no relleno: el relleno verde ya es "A tiempo" en la misma tarjeta. Lleva texto, no solo tono |
| `OrdenesCobrablesList` | Canal y estado en cada fila; sección aparte, no seleccionable, de "Ya pagadas · en producción" | El cajero cobra órdenes que siguen en cocina: sin el estado no sabe qué está cobrando |
| `ChannelForm` | Nombre de cliente obligatorio en `RETIRAR`/`DELIVERY` | Error inline, espejo de R4.6 |

### 7.3 Etiquetas por canal

Un solo texto genérico para tres acciones físicas distintas es parte de por qué el clic de salón se sentía burocrático.

| Canal · estado | Control | Confirmación | Toast |
|---|---|---|---|
| `RETIRAR` · `LISTA` | "Entregar" | "Se marcará la orden #N como retirada por el cliente" | "Orden retirada por el cliente" |
| `DELIVERY` · `LISTA` | "Marcar en camino" | "La orden #N sale a reparto" | "Orden en camino" |
| `DELIVERY` · `EN_CAMINO` | "Entregar" | "Se marcará la orden #N como entregada al cliente" | "Orden entregada al cliente" |

### 7.4 Compensación por perder `ENTREGADA` en salón

El mesero deja de distinguir "llévalo a la mesa" de "cóbrale a la mesa". Sin clic no hay dato, pero sí hay tiempo: la fila muestra **"Lista hace N min"** desde `listaEn`. "Lista hace 1 min" es ve a buscarla; "Lista hace 25 min" es ya está comiendo. Menos preciso que un estado, gratis en clics, y no hay que explicárselo a nadie.

### 7.5 Accesibilidad

- El tono nunca es el único canal: cada distintivo lleva texto ("En camino", "Pagada").
- `aria-label` de cada acción incluye el número de orden, como el resto de la lista.
- La sección de pagadas en producción es una lista, no botones deshabilitados: un control que no hace nada no debería recibir foco.

---

## 8. Plan de pruebas

**Dominio** (`Order.test.ts`)
- `SALON` no alcanza `ENTREGADA` ni `EN_CAMINO` desde ningún estado.
- `EN_CAMINO` no es alcanzable fuera de `DELIVERY`.
- `SALON`: `LISTA → COBRADA` permitida; `RETIRAR`/`DELIVERY`: rechazada.
- `registrarPago` en `ENVIADA_A_COCINA`: `DELIVERY` conserva el estado y queda `pagada`; `SALON` se rechaza.
- `registrarListo` estampa `listaEn`; una transición rechazada no lo estampa.

**Casos de uso**
- `CobrarOrden`: `SALON` en `ENVIADA_A_COCINA` se rechaza; `DELIVERY` se acepta y la orden **sigue en `ordenesActivas`** y en la cola del KDS (R9.7); segundo cobro rechazado (`ORDER_YA_COBRADA`) aunque el estado no sea `COBRADA`.
- `EntregarOrden`: orden pagada por anticipado termina en `COBRADA` con **dos** eventos de historial; orden sin pagar termina en `ENTREGADA`.
- `AgregarItemAOrden`: en `LISTA` de salón agrega y devuelve a `EN_PREPARACION` **sin razón**; en `LISTA` de delivery se rechaza.
- `CrearOrden*`: `RETIRAR`/`DELIVERY` sin nombre de cliente se rechazan (R4.6).

**Contrato de interfaz** (`transiciones.contract.test.tsx`)
- Las aristas se derivan del dominio **por canal**: la clave pasa de `desde→hasta` a `canal·desde→hasta`. Escenarios nuevos: `SALON·LISTA→COBRADA`, `RETIRAR·LISTA→ENTREGADA`, `DELIVERY·LISTA→EN_CAMINO`, `DELIVERY·EN_CAMINO→ENTREGADA`, `RETIRAR|DELIVERY·ENTREGADA→COBRADA`.
- El autolazo `ENTREGADA → ENTREGADA` desaparece de `NO_OPERADOR` junto con la arista.

**Contraste** (`urgencia.contrast.test.ts`): `--transito` cumple 4.5:1 con su foreground y 3:1 contra `--muted`, en los dos temas.

---

## 9. Riesgos y qué revisar después

| Riesgo | Mitigación |
|---|---|
| Es el cambio de dominio más grande desde el arranque de V2: toca cuatro métodos de `Order` y la prueba de contrato | El `Record` exhaustivo por canal y la prueba de contrato derivada del dominio hacen que lo que falte no compile o no pase |
| `pagada` derivado de `metodoPago` acopla dos conceptos | Es acoplamiento real: no existe un pago sin método. Si F4 necesita anular un pago (devolución, 1.9), el campo a añadir es el contra-movimiento, no un booleano |
| El cierre encadenado esconde una transición | Emite su propio evento de historial, con autor y estados; no es invisible |
| 1.9 tendrá que añadir `EN_CAMINO → CANCELADA` | Ya está anotado en el plan; esta tarea no toca ninguna arista de cancelación |

**A revisar cuando el sistema crezca:** si aparece un cuarto canal (mesa digital, agregador tipo Uber Eats), la ruta de entrega deja de ser una tabla de tres columnas y conviene modelarla como una lista ordenada de pasos por canal. Con tres, la tabla explícita se lee mejor que cualquier generalización.
