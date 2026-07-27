# Graph Report - .  (2026-07-27)

## Corpus Check
- 283 files · ~117,797 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 1540 nodes · 5437 edges · 81 communities (63 shown, 18 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 79 edges (avg confidence: 0.75)
- Token cost: 156,347 input · 0 output

## Community Hubs (Navigation)
- Order/Menu Use-Case Ports
- Prisma DB Repositories
- KDS & Cobro UI Containers
- Order Use-Cases (Dispatch)
- Order Use-Case Logic
- Order Domain Model
- Menu Admin Presenters
- Auth Use-Cases & User Domain
- Order UI Components
- Nav & Auth Presenters
- DI Container & Item Routes
- HTTP Order-Modify Routes
- Caja (Cash) Presenters
- User Admin Presenters
- Menu API Routes
- Order-Taking UI
- Auth Infrastructure
- Auth Use-Cases
- Caja Domain & Session
- TypeScript Config
- NPM Dependencies
- Caja Movements API
- Order-Item Use-Cases
- NPM Dependencies (2)
- Admin Containers
- Presentation API Facades
- Order Presenters
- Order Status/Entity
- Order-Menu Domain Bridge
- Caja Use-Cases
- Admin Presenters
- Menu Domain Model
- Caja Movement Domain
- Order Domain (Items)
- Caja Session Use-Cases
- DB Mappers
- Order Presenter/API
- Seed & User API
- Admin Presenter/HTTP
- Design Spec: Architecture
- Audit & Order Ports
- Design/Requirements Spec
- Stock-Approval Admin
- Menu Use-Cases
- Design Spec: Plan V2
- Storage Adapters
- System Spec (Louisiana)
- Design Spec (Domain)
- Order Use-Cases (Kitchen)
- Cobro/History API Routes
- NPM Deps (Build)
- Order Use-Cases (Cancel)
- Caja Domain (Tipo)
- Spec & CI Config
- Orders API Route
- Approval-Request API
- Order Presenter Domain
- Order Presenters (Item)
- Order Presenters (List)
- Design Spec (Roles)
- Auth Use-Cases (Login)
- Auth Infra (Session)
- Order Presenters (Cart)
- NPM Deps (Types)
- Order Use-Cases (Deliver)
- Admin Pages
- Caja Presenters (Report)
- NPM Deps (Test)
- Next.js Config
- NPM Deps (Lint)
- NPM Deps (Prisma)
- NPM Deps (React)
- NPM Deps (UI)
- NPM Deps (Misc)
- NPM Deps (Dev)
- PostCSS Config
- User Domain
- Tailwind Config
- Graphify Steering Doc

## God Nodes (most connected - your core abstractions)
1. `Money` - 107 edges
2. `Order` - 103 edges
3. `Result` - 81 edges
4. `User` - 72 edges
5. `OrderStatus` - 64 edges
6. `SessionUser` - 63 edges
7. `ok` - 60 edges
8. `err` - 60 edges
9. `Role` - 59 edges
10. `MenuItem` - 54 edges

## Surprising Connections (you probably didn't know these)
- `runInTransaction()` --references--> `@prisma/client`  [EXTRACTED]
  src/infrastructure/db/unitOfWork.ts → package.json
- `seedMenu()` --calls--> `getGestionarMenu()`  [EXTRACTED]
  scripts/seed.ts → src/infrastructure/di/container.ts
- `ADR-001: Modular monolith en Next.js` --rationale_for--> `Clean Architecture + SOLID`  [EXTRACTED]
  sistema-ordenes-camarones-louisiana-spec.md → .kiro/specs/restaurant-pos/design.md
- `Reconciliacion src/app vs src/presentation` --references--> `Capa presentation`  [EXTRACTED]
  src/presentation/README.md → .kiro/specs/restaurant-pos/design.md
- `CI (GitHub Actions)` --references--> `Contenedor DI (container.ts)`  [INFERRED]
  .github/workflows/ci.yml → .kiro/specs/restaurant-pos/design.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Flujo atomico del cobro (dinero)** — kiro_specs_restaurant_pos_design_cobrar_orden, kiro_specs_restaurant_pos_design_order, kiro_specs_restaurant_pos_design_movimiento_caja, kiro_specs_restaurant_pos_design_caja_session, kiro_specs_restaurant_pos_design_carrera_passthrough [EXTRACTED 1.00]
- **Regla de dependencia de Clean Architecture** — kiro_specs_restaurant_pos_design_presentation_layer, kiro_specs_restaurant_pos_design_application_layer, kiro_specs_restaurant_pos_design_domain_layer, kiro_specs_restaurant_pos_design_infrastructure_layer, kiro_specs_restaurant_pos_design_ports [EXTRACTED 1.00]
- **Pipeline de impresion de comanda** — kiro_specs_restaurant_pos_design_enviar_a_cocina, kiro_specs_restaurant_pos_design_encolar_comanda, kiro_specs_restaurant_pos_design_print_job, kiro_specs_restaurant_pos_design_servicio_impresion, kiro_specs_restaurant_pos_design_agente_impresion [EXTRACTED 1.00]

## Communities (81 total, 18 thin omitted)

### Community 0 - "Order/Menu Use-Case Ports"
Cohesion: 0.08
Nodes (20): CategoryRepository, MenuRepository, ResetStockEntrada, GenerarId, GestionarCategorias, GenerarId, ESTADOS_PERMITEN_AGREGAR, CambiarItemDeOrden (+12 more)

### Community 1 - "Prisma DB Repositories"
Cohesion: 0.05
Nodes (24): FakeOrdenEventoRepository, normalizar(), OrdenEvento, PrismaClientLike, toAuditEntryDomain(), toCategoryDomain(), toMenuItemDomain(), toOrderDomain() (+16 more)

### Community 2 - "KDS & Cobro UI Containers"
Cohesion: 0.06
Nodes (47): MetodoPago, METODOS_PAGO, CobroContainer(), KdsContainer(), mensajeError(), abrirActivas(), Arista, CUBIERTAS (+39 more)

### Community 3 - "Order Use-Cases (Dispatch)"
Cohesion: 0.12
Nodes (26): SessionUser, Clock, IdGenerator, OrdenEventoRepository, RealtimeNotifier, TransactionRunner, AgregarItemInput, AprobarOrdenInput (+18 more)

### Community 4 - "Order Use-Case Logic"
Cohesion: 0.12
Nodes (25): AgregarItemAOrden, ADMIN, MESERO, pendiente(), ACTOR, ADMIN, MESERO, CrearOrdenInput (+17 more)

### Community 5 - "Order Domain Model"
Cohesion: 0.06
Nodes (8): OrderRepository, CrearOrden, EstablecerObservacionOrden, ESTADOS_TERMINALES, TransicionInput, Order, OrderStatus, aristasDelDominio()

### Community 6 - "Menu Admin Presenters"
Cohesion: 0.13
Nodes (33): ajustarStock(), crearCategoria(), crearPlato(), CrearPlatoPayload, editarPlato(), EditarPlatoPayload, eliminarCategoria(), eliminarPlato() (+25 more)

### Community 7 - "Auth Use-Cases & User Domain"
Cohesion: 0.09
Nodes (8): GestionarUsuarios, FakeUserRepository, AbrirCajaInput, CerrarCajaInput, IngresoRetiroManualInput, RegistrarCompraMenorInput, RegistrarPagoProveedorInput, User

### Community 8 - "Order UI Components"
Cohesion: 0.10
Nodes (26): MENU, ORDEN, Peticion, peticiones, EstadoBadge(), EstadoBadgeProps, CLASES_TONO, clasesTono() (+18 more)

### Community 9 - "Nav & Auth Presenters"
Cohesion: 0.10
Nodes (23): extends, ignorePatterns, node_modules/, coverage/, .next/, next/core-web-vitals, metadata, Home() (+15 more)

### Community 10 - "DI Container & Item Routes"
Cohesion: 0.13
Nodes (25): ADR-0001, POST(), POST(), POST(), POST(), CambiarItemBody, DELETE(), POST() (+17 more)

### Community 11 - "HTTP Order-Modify Routes"
Cohesion: 0.14
Nodes (26): GET(), GET(), GET(), POST(), POST(), esAccionValida(), ModificarBody, POST() (+18 more)

### Community 12 - "Caja (Cash) Presenters"
Cohesion: 0.16
Nodes (26): abrirCaja(), cerrarCaja(), estadoCaja(), MovimientoManualPayload, registrarMovimiento(), TipoMovimientoManual, CajaContainer(), diferenciaEnVivo() (+18 more)

### Community 13 - "User Admin Presenters"
Cohesion: 0.16
Nodes (26): activarUsuario(), asignarRol(), crearUsuario(), CrearUsuarioPayload, desactivarUsuario(), establecerPuedeCobrar(), listarUsuarios(), patch() (+18 more)

### Community 14 - "Menu API Routes"
Cohesion: 0.19
Nodes (24): DELETE(), PATCH(), PUT(), GET(), POST(), DELETE(), PATCH(), POST() (+16 more)

### Community 15 - "Order-Taking UI"
Cohesion: 0.15
Nodes (27): OrderTakingContainer(), agregarAlBorrador(), borradorAPayload(), borradorExcedeStock(), borradorInicial(), cambiarCantidadBorrador(), cambiarObservacionBorrador(), cantidadEnBorrador() (+19 more)

### Community 16 - "Auth Infrastructure"
Cohesion: 0.11
Nodes (19): LoginBody, POST(), POST(), CrearUsuarioInput, Role, UserProps, SessionTokenPayload, secretoEnBytes() (+11 more)

### Community 17 - "Auth Use-Cases"
Cohesion: 0.12
Nodes (7): AuthService, UserRepository, StubAuthService, Login, LoginInput, LoginResult, StubAuthService

### Community 18 - "Caja Domain & Session"
Cohesion: 0.28
Nodes (13): defaultIdGen, RegistrarMovimientoEfectivoParams, calcularCierre(), diferencia(), efectivoEsperado(), esLibro(), Libro, LIBROS (+5 more)

### Community 19 - "TypeScript Config"
Cohesion: 0.07
Nodes (27): dom, dom.iterable, esnext, next-env.d.ts, .next/types/**/*.ts, **/*.ts, **/*.tsx, compilerOptions (+19 more)

### Community 20 - "NPM Dependencies"
Cohesion: 0.07
Nodes (27): @aws-sdk/client-s3, bcryptjs, class-variance-authority, clsx, jose, jsonwebtoken, lucide-react, next (+19 more)

### Community 21 - "Caja Movements API"
Cohesion: 0.21
Nodes (22): POST(), POST(), ejecutarPorTipo(), esTipoManual(), POST(), TipoManual, GET(), cajaIdGen() (+14 more)

### Community 22 - "Order-Item Use-Cases"
Cohesion: 0.16
Nodes (19): crearOrden(), crearItem(), plato(), montar(), montar(), crearOrdenConItem(), crearPlato(), crearOrdenEntregada() (+11 more)

### Community 23 - "NPM Dependencies (2)"
Cohesion: 0.09
Nodes (23): autoprefixer, eslint, eslint-config-next, devDependencies, autoprefixer, eslint, eslint-config-next, postcss (+15 more)

### Community 24 - "Admin Containers"
Cohesion: 0.18
Nodes (13): AuditFiltro, listarAuditoria(), listarHistorial(), AdminGate(), AdminGateProps, AuditoriaContainer(), HistorialOrdenContainer(), AuditFiltroBar() (+5 more)

### Community 25 - "Presentation API Facades"
Cohesion: 0.16
Nodes (19): AccionModificacion, apiFetch(), ErrorBody, agregarItem(), cambiarItem(), cancelarOrden(), cobrarOrden(), crearOrden() (+11 more)

### Community 26 - "Order Presenters"
Cohesion: 0.22
Nodes (18): accionesDe(), agregarPlato(), alternarQuitar(), borradorModificacion(), DraftModificacion, errorModificacion(), fijarCantidad(), mensajeModificada() (+10 more)

### Community 27 - "Order Status/Entity"
Cohesion: 0.11
Nodes (6): CrearPlatoInput, EditarPlatoInput, ResultadoCierre, MenuItemProps, Money, OrderItemProps

### Community 28 - "Order-Menu Domain Bridge"
Cohesion: 0.16
Nodes (6): CrearOrdenConItems, CrearOrdenConItemsInput, descripcionCreacion(), AuditEntryProps, OrdenEventoProps, DomainError

### Community 29 - "Caja Use-Cases"
Cohesion: 0.13
Nodes (6): CajaRepository, AbrirCaja, IngresoRetiroManual, RegistrarCompraMenor, registrarMovimientoEfectivo(), crearSesion()

### Community 30 - "Admin Presenters"
Cohesion: 0.20
Nodes (15): ESTADOS, ETIQUETAS, etiquetaTipo(), etiquetaValor(), fechaHora(), impactoTexto(), tonoDe(), TonoEvento (+7 more)

### Community 32 - "Caja Movement Domain"
Cohesion: 0.13
Nodes (6): CerrarCajaResultado, FakeCajaRepository, COBRADOR, COMPROBANTE, SIN_PERMISO, CajaSession

### Community 33 - "Order Domain (Items)"
Cohesion: 0.14
Nodes (3): aplicar(), resolver(), OrderItem

### Community 34 - "Caja Session Use-Cases"
Cohesion: 0.25
Nodes (9): FECHA, RegistrarPagoProveedor, crearAdmin(), crearIdGen(), crearMesero(), CAJA_ESTADOS, CajaEstado, esCajaEstado() (+1 more)

### Community 35 - "DB Mappers"
Cohesion: 0.23
Nodes (10): decimalToMoney(), decimalToMoneyOrNull(), moneyToDecimal(), moneyToDecimalOrNull(), OrderRowWithItems, toCajaSessionDomain(), toMovimientoCajaDomain(), toOrdenEventoDomain() (+2 more)

### Community 36 - "Order Presenter/API"
Cohesion: 0.15
Nodes (11): ApiError, listarMenu(), ordenesActivas(), ajustarStockLocal(), mensajeError(), recargarOrden(), FaltantesModal(), FaltantesModalProps (+3 more)

### Community 37 - "Seed & User API"
Cohesion: 0.23
Nodes (13): main(), prisma, seedMenu(), seedUsuarios(), USUARIOS, esRol(), PATCH(), CrearUsuarioBody (+5 more)

### Community 38 - "Admin Presenter/HTTP"
Cohesion: 0.24
Nodes (12): ETIQUETA_ACCION, etiquetaAccion(), formatearValor(), formatFechaHora(), resumenDetalle(), AuditTable(), AuditTableProps, AuditEntryDTO (+4 more)

### Community 39 - "Design Spec: Architecture"
Cohesion: 0.16
Nodes (15): AbrirCaja, CajaSession (Sesion_Caja), Carrera_Passthrough, CerrarCaja, CobrarOrden, Libro (EFECTIVO / TRANSFERENCIA), MovimientoCaja (Movimiento_Caja), Permiso_Cobrar (puedeCobrar) (+7 more)

### Community 40 - "Audit & Order Ports"
Cohesion: 0.19
Nodes (6): AuditFiltro, AuditRepository, TransactionalRepositories, FakeAuditRepository, repoNoUsado(), AuditEntry

### Community 41 - "Design/Requirements Spec"
Cohesion: 0.18
Nodes (14): Category (Categoria), CrearOrden / CrearOrdenConItems, MenuItem (Plato), Money (value object), Order (Orden), OrderChannel / Canal (SALON, DELIVERY, RETIRAR), OrderItem (Item_Orden), Property 2: Total derivado, nunca manual (+6 more)

### Community 42 - "Stock-Approval Admin"
Cohesion: 0.23
Nodes (9): aprobarOrden(), pendientesAprobacion(), rechazarOrden(), AprobacionesContainer(), AprobacionesPanel(), AprobacionesPanelProps, ETIQUETA_CANAL, money() (+1 more)

### Community 44 - "Design Spec: Plan V2"
Cohesion: 0.19
Nodes (13): AgregarItemAOrden, AuditEntry (Registro_Auditoria), CancelarOrden, EncolarComanda, EnviarACocina, MenuRepository, OrderStatus (maquina de estados), PrintJob (Trabajo_Impresion) (+5 more)

### Community 45 - "Storage Adapters"
Cohesion: 0.23
Nodes (4): StorageService, FakeStorageService, EXTENSION_POR_MIME, S3StorageService

### Community 46 - "System Spec (Louisiana)"
Cohesion: 0.24
Nodes (11): Capa application (use cases), Clean Architecture + SOLID, Patron Container/Presenter, Capa domain, Capa infrastructure, Capa presentation, Proveedor_UI (UIProvider), Decision: continuar sobre feature/update-all (no reescribir) (+3 more)

### Community 47 - "Design Spec (Domain)"
Cohesion: 0.22
Nodes (11): AuthService (JwtAuthService), CajaRepository, Clock (SystemClock), Patron Facade, MarcarOrdenLista, Middleware de Next (autorizacion edge), Ports (interfaces de aplicacion), RealtimeNotifier (PollingNotifier) (+3 more)

### Community 48 - "Order Use-Cases (Kitchen)"
Cohesion: 0.25
Nodes (8): AccionResuelta, deltasDeStock(), descripcionModificacion(), ESTADOS_MODIFICABLES, ModificarOrdenEnCocina, ModificarOrdenResultado, sumaUnidades(), modificar()

### Community 49 - "Cobro/History API Routes"
Cohesion: 0.27
Nodes (8): esMetodoValido(), POST(), GET(), ComprobanteInput, getCobrarOrden(), getOrdenEventoRepository(), getStorageService(), toOrdenEventoDTO()

### Community 50 - "NPM Deps (Build)"
Cohesion: 0.22
Nodes (9): scripts, build, dev, lint, prisma:generate, start, test, test:watch (+1 more)

### Community 51 - "Order Use-Cases (Cancel)"
Cohesion: 0.28
Nodes (4): SolicitarAprobacionInput, SolicitarAprobacionStock, validarDatosDeCanal(), Faltante

### Community 52 - "Caja Domain (Tipo)"
Cohesion: 0.29
Nodes (5): CerrarCaja, pushMov(), puente(), mov(), crearMovimiento()

### Community 53 - "Spec & CI Config"
Cohesion: 0.29
Nodes (7): CI (GitHub Actions), Contenedor DI (container.ts), PostgreSQL / Neon, OrderRepository, Esquema Prisma, Decision: lanzamiento limpio sin migracion de datos, ADR-004: PostgreSQL en Neon con pooled connection

### Community 54 - "Orders API Route"
Cohesion: 0.43
Nodes (6): CrearOrdenBody, esCanalValido(), parseItems(), POST(), CrearOrdenItemInput, getCrearOrdenConItems()

### Community 55 - "Approval-Request API"
Cohesion: 0.43
Nodes (6): Body, esCanalValido(), parseItems(), POST(), SolicitarAprobacionItemInput, getSolicitarAprobacionStock()

### Community 56 - "Order Presenter Domain"
Cohesion: 0.33
Nodes (5): ORDER_CHANNELS, ChannelFields(), ChannelFieldsProps, ETIQUETA_CANAL, OrderDraft

### Community 57 - "Order Presenters (Item)"
Cohesion: 0.33
Nodes (5): Cart(), CartLine, CartProps, CartView, money()

### Community 58 - "Order Presenters (List)"
Cohesion: 0.43
Nodes (6): descripcion(), ETIQUETA_CANAL, money(), OrdenesActivasList(), OrdenesActivasListProps, puedeEntregar()

### Community 59 - "Design Spec (Roles)"
Cohesion: 0.40
Nodes (6): Agente_Impresion, Decision: cola en DB + agente local para impresion, KDS (pantalla de cocina), PrintJobRepository, Servicio_Impresion, usePollingOrders (hook)

### Community 62 - "Order Presenters (Cart)"
Cohesion: 0.60
Nodes (4): MenuGrid(), MenuGridProps, puedeAgregarPlato(), puedeComponerPlato()

### Community 63 - "NPM Deps (Types)"
Cohesion: 0.50
Nodes (3): name, private, version

### Community 64 - "Order Use-Cases (Deliver)"
Cohesion: 0.50
Nodes (3): stockCeviche(), stockDe(), stockDe()

## Knowledge Gaps
- **182 isolated node(s):** `extends`, `next/core-web-vitals`, `node_modules/`, `coverage/`, `nextConfig` (+177 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **18 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `runInTransaction()` connect `Prisma DB Repositories` to `NPM Dependencies`?**
  _High betweenness centrality (0.086) - this node is a cross-community bridge._
- **Why does `@prisma/client` connect `NPM Dependencies` to `Prisma DB Repositories`?**
  _High betweenness centrality (0.086) - this node is a cross-community bridge._
- **Why does `dependencies` connect `NPM Dependencies` to `NPM Deps (Types)`?**
  _High betweenness centrality (0.085) - this node is a cross-community bridge._
- **What connects `extends`, `next/core-web-vitals`, `node_modules/` to the rest of the system?**
  _182 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Order/Menu Use-Case Ports` be split into smaller, more focused modules?**
  _Cohesion score 0.07663828211773417 - nodes in this community are weakly interconnected._
- **Should `Prisma DB Repositories` be split into smaller, more focused modules?**
  _Cohesion score 0.05405405405405406 - nodes in this community are weakly interconnected._
- **Should `KDS & Cobro UI Containers` be split into smaller, more focused modules?**
  _Cohesion score 0.06468797564687975 - nodes in this community are weakly interconnected._