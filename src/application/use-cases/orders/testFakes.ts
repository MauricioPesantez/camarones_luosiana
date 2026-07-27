import type { AuditFiltro } from "@/application/ports/AuditRepository";
import type { AuditRepository } from "@/application/ports/AuditRepository";
import type { CajaRepository } from "@/application/ports/CajaRepository";
import type { CategoryRepository } from "@/application/ports/CategoryRepository";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { MenuRepository } from "@/application/ports/MenuRepository";
import type { OrdenEventoRepository } from "@/application/ports/OrdenEventoRepository";
import type { OrderRepository } from "@/application/ports/OrderRepository";
import type { RealtimeNotifier } from "@/application/ports/RealtimeNotifier";
import type { StorageService } from "@/application/ports/StorageService";
import type {
  TransactionRunner,
  TransactionalRepositories,
} from "@/application/ports/TransactionRunner";
import type { UserRepository } from "@/application/ports/UserRepository";
import { AuditEntry } from "@/domain/audit/AuditEntry";
import { CATEGORIA_CON_PLATOS, Category } from "@/domain/menu/Category";
import { MenuItem } from "@/domain/menu/MenuItem";
import type { OrdenEvento } from "@/domain/order/OrdenEvento";
import { Order } from "@/domain/order/Order";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";

/**
 * Repositorios y facades en memoria compartidos por las pruebas de los casos de
 * uso de órdenes. No usan DB ni mocks de librerías: implementan los puertos con
 * estructuras de datos simples para validar la lógica real de los casos de uso.
 */

/** Repositorio de órdenes en memoria. */
export class FakeOrderRepository implements OrderRepository {
  readonly store = new Map<string, Order>();

  agregar(order: Order): void {
    this.store.set(order.id, order);
  }

  async crear(order: Order): Promise<Order> {
    this.store.set(order.id, order);
    return order;
  }

  async obtener(id: string): Promise<Order | null> {
    return this.store.get(id) ?? null;
  }

  async activas(): Promise<Order[]> {
    return [...this.store.values()].filter(
      (o) =>
        o.estado !== OrderStatus.PENDIENTE_APROBACION &&
        o.estado !== OrderStatus.CERRADA &&
        o.estado !== OrderStatus.CANCELADA,
    );
  }

  async pendientesAprobacion(): Promise<Order[]> {
    return [...this.store.values()].filter(
      (o) => o.estado === OrderStatus.PENDIENTE_APROBACION,
    );
  }

  async cobradas(): Promise<Order[]> {
    return [...this.store.values()].filter(
      (o) => o.estado === OrderStatus.COBRADA,
    );
  }

  async guardar(order: Order): Promise<void> {
    this.store.set(order.id, order);
  }
}

/** Repositorio de menú en memoria con `ajustarStock` que aplica auto-86. */
export class FakeMenuRepository implements MenuRepository {
  readonly store = new Map<string, MenuItem>();

  agregar(item: MenuItem): void {
    this.store.set(item.id, item);
  }

  async listar(): Promise<MenuItem[]> {
    return [...this.store.values()];
  }

  async obtener(id: string): Promise<MenuItem | null> {
    return this.store.get(id) ?? null;
  }

  async guardar(item: MenuItem): Promise<void> {
    this.store.set(item.id, item);
  }

  async eliminar(id: string): Promise<void> {
    this.store.delete(id);
  }

  async contarPorCategoria(categoriaId: string): Promise<number> {
    return [...this.store.values()].filter((i) => i.categoriaId === categoriaId)
      .length;
  }

  async ajustarStock(id: string, delta: number): Promise<MenuItem> {
    const item = this.store.get(id);
    if (!item) {
      throw new Error(`FakeMenuRepository: no existe el plato ${id}`);
    }
    if (delta < 0) {
      item.decrementar(-delta);
    } else if (delta > 0) {
      item.incrementar(delta);
    }
    return item;
  }
}

/**
 * Repositorio de categorías en memoria.
 *
 * Recibe el repositorio de menú para reproducir la clave foránea: igual que la
 * base, rechaza eliminar una categoría que aún tenga platos. Así el fake ejerce
 * el mismo contrato que `PrismaCategoryRepository`, incluida la carrera entre
 * la comprobación del caso de uso y el borrado.
 */
export class FakeCategoryRepository implements CategoryRepository {
  readonly store = new Map<string, Category>();

  constructor(private readonly menu?: FakeMenuRepository) {}

  agregar(categoria: Category): void {
    this.store.set(categoria.id, categoria);
  }

  async listar(): Promise<Category[]> {
    return [...this.store.values()].sort(
      (a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre),
    );
  }

  async obtener(id: string): Promise<Category | null> {
    return this.store.get(id) ?? null;
  }

  async guardar(categoria: Category): Promise<void> {
    this.store.set(categoria.id, categoria);
  }

  async eliminar(id: string): Promise<void> {
    if (this.menu && (await this.menu.contarPorCategoria(id)) > 0) {
      throw new DomainError(
        "La categoría tiene platos asociados",
        CATEGORIA_CON_PLATOS,
      );
    }
    this.store.delete(id);
  }

  async reordenar(idsEnOrden: readonly string[]): Promise<void> {
    idsEnOrden.forEach((id, indice) => this.store.get(id)?.reordenar(indice));
  }
}

/** Repositorio de auditoría en memoria. */
export class FakeAuditRepository implements AuditRepository {
  readonly entries: AuditEntry[] = [];

  async registrar(entry: AuditEntry): Promise<void> {
    this.entries.push(entry);
  }

  async listar(_filtro?: AuditFiltro): Promise<AuditEntry[]> {
    return [...this.entries];
  }
}

/** Historial de la orden en memoria; conserva el orden de inserción (R23.3). */
export class FakeOrdenEventoRepository implements OrdenEventoRepository {
  readonly eventos: OrdenEvento[] = [];

  async registrar(evento: OrdenEvento): Promise<void> {
    this.eventos.push(evento);
  }

  async listarPorOrden(orderId: string): Promise<OrdenEvento[]> {
    return this.eventos.filter((e) => e.orderId === orderId);
  }
}

/** Notificador de realtime que registra los canales notificados. */
export class FakeRealtimeNotifier implements RealtimeNotifier {
  readonly notificados: string[] = [];

  async notificarCambio(canal: string): Promise<void> {
    this.notificados.push(canal);
  }
}

/** Generador de ids determinista para pruebas. */
export class FakeIdGenerator implements IdGenerator {
  private contador = 0;

  constructor(private readonly prefijo = "id") {}

  generate(): string {
    this.contador += 1;
    return `${this.prefijo}-${this.contador}`;
  }
}

/** Reloj fijo para pruebas. */
export class FakeClock implements Clock {
  constructor(private readonly fecha = new Date("2026-01-01T12:00:00.000Z")) {}

  now(): Date {
    return this.fecha;
  }
}

/** Stub que lanza si se usa: cubre puertos no relevantes para una prueba. */
function repoNoUsado<T extends object>(nombre: string): T {
  return new Proxy({} as T, {
    get() {
      throw new Error(`${nombre} no debería usarse en esta prueba`);
    },
  });
}

/**
 * `TransactionRunner` de paso directo (pass-through) para pruebas: ejecuta la
 * función con los repositorios en memoria sin abrir una transacción real. La
 * atomicidad se prueba con la implementación Prisma en otro nivel; aquí se
 * valida la lógica del caso de uso.
 */
export class FakeTransactionRunner implements TransactionRunner {
  /** Historial usado por la corrida; expuesto para poder aseverar eventos. */
  readonly historial: FakeOrdenEventoRepository;

  constructor(
    private readonly orders: OrderRepository,
    private readonly menu: MenuRepository,
    private readonly audit: AuditRepository = new FakeAuditRepository(),
    private readonly caja?: CajaRepository,
    historial: FakeOrdenEventoRepository = new FakeOrdenEventoRepository(),
  ) {
    this.historial = historial;
  }

  run<T>(fn: (repos: TransactionalRepositories) => Promise<T>): Promise<T> {
    const repos: TransactionalRepositories = {
      orders: this.orders,
      menu: this.menu,
      audit: this.audit,
      historial: this.historial,
      caja: this.caja ?? repoNoUsado<CajaRepository>("CajaRepository"),
      users: repoNoUsado<UserRepository>("UserRepository"),
    };
    return fn(repos);
  }
}

/**
 * `StorageService` en memoria para pruebas de cobro por transferencia. Registra
 * las subidas realizadas y devuelve una URL determinista basada en el orderId,
 * sin tocar S3.
 */
export class FakeStorageService implements StorageService {
  readonly subidas: { orderId: string; mime: string }[] = [];

  async subirComprobante(
    orderId: string,
    _archivo: Buffer,
    mime: string,
  ): Promise<string> {
    this.subidas.push({ orderId, mime });
    return `https://storage.test/comprobantes/${orderId}`;
  }
}
