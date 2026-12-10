# Tablero del admin — diseño

Fecha: 2026-12-01 · Estado: borrador para aprobación · Maqueta: `.superpowers/brainstorm/86692-1796174577/content/layout.html` (opción A)

## Intención

El dueño quiere ver, de un vistazo y solo él, cómo va el negocio: qué se vende, cuándo, por qué canal y si va mejor o peor que antes. Lo quiere al estilo Power BI: no una página fija sino un tablero que se explora. Hacer clic en un producto filtra todo lo demás a ese producto (filtro cruzado), para responder cosas como "¿el Combo Mixto Duo se pide más a domicilio o en el local, y a qué hora?" sin crear gráficos nuevos.

Pocos gráficos, todos con peso. Es para uso personal del admin.

## Objetivos

- Página `/admin/tablero`, visible solo para el rol `admin` (página y API).
- Barra de filtros arriba: rango de fechas y canal. Un chip muestra el filtro cruzado activo y lo quita con ✕.
- 3 cifras: venta, órdenes y ticket promedio, cada una con su variación contra el periodo anterior de igual duración.
- 4 gráficos en cuadrícula 2×2 (una columna en pantallas angostas):
  1. **Lo más vendido.** Barras horizontales ordenadas, con pestañas por categoría (Combos / Extras / Bebidas, tomadas de los datos). Clic en una barra activa el filtro cruzado; otro clic lo quita.
  2. **Ventas por día.** Línea del periodo y, punteada, la del periodo anterior.
  3. **¿Cuándo se llena?** Mapa de calor día de la semana × hora.
  4. **Canal por semana.** Barras apiladas local / para llevar / domicilio.
- Todas las cifras las calcula el servidor; el front solo las dibuja. Cada cambio de filtro es una petición. Mientras carga, se siguen viendo los gráficos anteriores.

## No objetivos

- Profundizar (mes → semana → día) y filtro cruzado desde la línea, el mapa de calor o el canal. Solo "Lo más vendido" filtra a los demás; el canal se filtra desde la barra superior.
- Rango de fechas libre: solo atajos (7, 30, 90 días, este mes).
- Exportar, imprimir, actualización en vivo, guardar filtros en la URL.
- Ventas por mesero, efectivo vs transferencia (eso lo cubre el cuadre), comparación año contra año.

## Anti-objetivos (fallaría aunque "funcione")

- Que la venta del tablero no cuadre con el cierre de caja de los mismos días.
- Contar órdenes anuladas, consumos de empleados o cortesías como venta.
- Que la consulta pese tanto que se note en el POS durante el servicio.
- Que lo vea alguien que no sea admin.

## Restricciones

- Next 16, React 19, Tailwind. Seguir el patrón de las páginas de admin (`AppShell`, `useAuth`) y de las rutas de admin (`getAuthenticatedUser` + `rol !== "admin"` → 403, como `app/api/admin/cuadre/route.ts`).
- Fechas en hora de Ecuador (`lib/fecha-ecuador.ts`, `ZONA_HORARIA`): el día, la hora y el día de la semana se calculan en `America/Guayaquil`, nunca en UTC.
- Antes de escribir la interfaz, consultar el plugin Modern Web Guidance (regla del proyecto) con Node 22 de nvm.

## Enfoques considerados

- **Recharts (elegido).** Componentes de React, encaja con el código, y cubre la línea y las barras apiladas con ejes y tooltips. No trae mapa de calor; se hace con una cuadrícula de CSS.
- **ECharts.** Es la más parecida a Power BI y trae mapa de calor nativo, pero se configura con objetos grandes en vez de componentes y es la más pesada.
- **Chart.js.** Dibuja en canvas, necesita un plugin para el mapa de calor y se estiliza por configuración, no con Tailwind.

El dueño eligió Recharts.

Dónde se calcula:

- **En el servidor (elegido).** Una petición por cambio de filtro, de 100 a 300 ms, con una respuesta de pocos KB. Mantiene la regla del proyecto y deja cada definición en un solo lugar.
- **En el navegador.** El filtro cruzado sería instantáneo, pero viajarían todas las órdenes del rango (alrededor de 1 MB en 90 días) y las definiciones del negocio quedarían en el cliente. Lo descartó el dueño, siguiendo la regla de nómina.

## Diseño

### Qué cuenta como venta

Exactamente la regla del cuadre (`calcularResumenCuadre` en `types/cuadre.ts`):

- Fuera las órdenes anuladas (`ORDENES_VIGENTES`).
- Fuera los consumos de empleados (`tipoOperacion === 'CONSUMO_EMPLEADO'` o `empleadoId` presente).
- Fuera el mixto rechazado (`estado === 'cancelada'` y `origenCobro === ORIGEN_TRANSFERENCIA_PARCIAL`).
- Venta de la orden = `total − costoEnvio` (`obtenerCostoEnvio`): el envío es del motorizado.
- Cuentan las órdenes cobradas y las por cobrar, igual que en `ventasTotales`. _(Decisión de Claude: así cuadra con el cierre.)_
- La orden se ubica en el día y la hora de su `createdAt` en hora de Ecuador.

El constructor reutiliza o extrae ese predicado; no lo copia en silencio, para que las dos reglas no se separen con el tiempo.

### Producto

- Unidades = suma de `Item.cantidad`, sin las cortesías (`esCortesia`).
- Dinero del producto = suma de `Item.subtotal`, antes del descuento de la orden, porque el descuento se guarda a nivel de orden y no se reparte por item. _(Decisión de Claude: la diferencia es pequeña y repartirlo complicaría el cálculo.)_
- Se agrupa por `productoId`, con el nombre y la categoría actuales del `Producto`.

### Qué muestra cada gráfico

|                  | Sin filtro cruzado                       | Con producto P seleccionado                        |
| ---------------- | ---------------------------------------- | -------------------------------------------------- |
| Venta            | Σ venta de órdenes                       | Σ dinero de P                                      |
| 2ª cifra         | Órdenes                                  | Unidades de P                                      |
| Ticket promedio  | venta / órdenes                          | venta de las órdenes que incluyen P / esas órdenes |
| Ventas por día   | venta diaria; punteada: periodo anterior | dinero diario de P; punteada: venta diaria total   |
| Mapa de calor    | órdenes por (día de la semana, hora)     | unidades de P por (día de la semana, hora)         |
| Canal por semana | órdenes por canal y semana               | unidades de P por canal y semana                   |
| Lo más vendido   | todas las barras normales                | P resaltada, el resto atenuado                     |

- Variación contra el periodo anterior: se aplica a las 3 cifras con los mismos filtros (canal y producto) sobre el periodo anterior.
- Semanas de lunes a domingo, en hora de Ecuador. Las semanas parciales de los extremos se muestran como están.
- El mapa de calor muestra solo las horas que tienen alguna orden en el rango, calculadas sin el filtro cruzado para que las columnas no salten al hacer clic.
- El filtro cruzado se mantiene al cambiar de pestaña de categoría y al cambiar de canal. Se quita solo con ✕, con otro clic en la barra, o si el producto ya no aparece en el rango elegido.
- Si el rango no tiene órdenes, se muestra un estado vacío en vez de gráficos en cero.

### Datos y API

**Regla:** el backend decide qué son los números; el front decide cómo se ven. Es la misma regla que en nómina. Ninguna definición del negocio (venta, ticket, unidades sin cortesía, variación) vive en un componente.

- `GET /api/admin/tablero?desde=YYYY-MM-DD&hasta=YYYY-MM-DD&canal=…&productoId=…`, solo admin. `canal` y `productoId` son opcionales; `canal` solo acepta `local`, `para_llevar` o `domicilio`.
- Devuelve el tablero ya armado, una sola forma con o sin filtro cruzado:
  - `cifras`: venta, segunda cifra (órdenes o unidades) y ticket promedio, cada una con su valor del periodo anterior y su variación %.
  - `masVendido`: por categoría, lista de `{ productoId, nombre, unidades, dinero }` ordenada. No se filtra por producto (siempre muestra todos para poder cambiar la selección); sí se filtra por canal.
  - `ventasPorDia`: `{ fecha, valor, referencia }`, donde `referencia` es la línea punteada (periodo anterior, o el total si hay producto).
  - `mapaCalor`: `horas` (columnas, calculadas sin el filtro de producto) y celdas `{ diaSemana, hora, valor }`.
  - `canalPorSemana`: `{ semanaInicio, local, para_llevar, domicilio }`.
- El servidor trae las órdenes del periodo actual y del anterior (igual duración) con `select` mínimo, y las agrega con funciones puras de `lib/tablero.ts`. Así la lógica se prueba sin base de datos y queda en un solo lugar, reutilizable si otro reporte necesita la misma cifra.
- Las cortesías y la regla de venta se aplican en el servidor, antes de agregar.
- Tope de 90 días por periodo, validado en la API. _(Comentario `shortcut:` en el código: se agrega en memoria tras una consulta con `select`; si algún día se necesita un año, agregar en SQL.)_

### Qué hace el front

- Pide el tablero cuando cambian fechas, canal o producto. Si llega una respuesta vieja después de una nueva (clics rápidos), se descarta (`AbortController`).
- Mientras carga, deja los gráficos anteriores visibles con `aria-busy` y un indicador discreto; nada de pantallas en blanco entre clics.
- Solo presentación: ancho de barras, intensidad de color del mapa de calor, formato de dinero y fechas, % dentro de un tooltip a partir de valores recibidos.

### Interfaz

- **"Lo más vendido" se hace en HTML, no con Recharts:** cada barra es un `<button>` con ancho por CSS (como en la maqueta). Así el filtro cruzado funciona con teclado y lector de pantalla (`aria-pressed`).
- Recharts para "Ventas por día" (`LineChart`) y "Canal por semana" (`BarChart` apilado), con tooltips.
- El mapa de calor es una cuadrícula CSS; cada celda lleva una etiqueta accesible ("Sábado 20:00 · 34 órdenes").
- Entrada nueva "Tablero" en la sección "Análisis" de `lib/navegacion.ts`, antes de Reportes.

### Pruebas

- `lib/tablero.test.ts` (script `test:tablero`, mismo estilo que los demás): la regla de venta excluye anuladas, consumos, cortesías y el mixto rechazado; una orden a las 23:30 hora de Ecuador cae en su día y no en el siguiente; los valores con y sin filtro cruzado; la variación contra el periodo anterior.
- La API: 401 sin sesión, 403 para quien no es admin, 400 si el rango pasa de 90 días o el canal no es válido, y que con `productoId` las cifras cambien a las del producto.

## Queda a criterio del constructor

- Colores exactos (paleta de Tailwind del proyecto; 3 colores distinguibles para los canales).
- Atajo de fecha por defecto (30 días sugerido).
- Cómo se carga Recharts (import normal o dinámico en la página).
- Textos de los estados vacíos y de carga.

## Hallazgo aparte (fuera de alcance)

`app/api/admin/reportes/cortesias/route.ts` y `app/api/admin/reportes/modificaciones/route.ts` no verifican sesión ni rol: cualquiera que conozca la URL puede leerlos. No es parte del tablero; conviene corregirlo por separado.
