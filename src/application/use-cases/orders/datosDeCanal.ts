import { OrderChannel } from "@/domain/order/OrderChannel";
import { DomainError } from "@/domain/shared/DomainError";

/** Datos de cliente/mesa que una orden trae al crearse, sea cual sea la vía. */
export interface DatosDeCanal {
  canal: OrderChannel;
  mesa?: number | null;
  clienteNombre?: string | null;
  clienteDireccion?: string | null;
}

/**
 * Reglas de datos requeridos por canal (R4.4, R4.5, R4.6):
 *
 * - `SALON` exige un número de mesa entero positivo.
 * - `DELIVERY` exige la dirección del cliente.
 * - `RETIRAR` y `DELIVERY` exigen el nombre del cliente (R4.6): sin nombre no
 *   hay forma de entregar el pedido correcto cuando quien lo recoge no es quien
 *   lo pidió, y en delivery el repartidor no tiene a quién preguntar.
 *
 * Vive fuera de los casos de uso porque `CrearOrden` y `CrearOrdenConItems`
 * tienen que aplicar exactamente las mismas reglas: dos copias divergen, y la
 * que se olvide se convierte en la puerta trasera por la que entran órdenes sin
 * los datos que la operación necesita.
 */
export function validarDatosDeCanal(input: DatosDeCanal): void {
  if (input.canal === OrderChannel.SALON) {
    if (input.mesa === undefined || input.mesa === null) {
      throw new DomainError(
        "Una orden de salón requiere el número de mesa",
        "ORDER_SALON_SIN_MESA",
      );
    }
    if (!Number.isInteger(input.mesa) || input.mesa <= 0) {
      throw new DomainError(
        "El número de mesa debe ser un entero positivo",
        "ORDER_MESA_INVALIDA",
      );
    }
  }

  if (input.canal === OrderChannel.DELIVERY) {
    const direccion = input.clienteDireccion?.trim();
    if (!direccion) {
      throw new DomainError(
        "Una orden de delivery requiere la dirección del cliente",
        "ORDER_DELIVERY_SIN_DIRECCION",
      );
    }
  }

  if (
    input.canal === OrderChannel.DELIVERY ||
    input.canal === OrderChannel.RETIRAR
  ) {
    const nombre = input.clienteNombre?.trim();
    if (!nombre) {
      throw new DomainError(
        "Una orden para llevar o a domicilio requiere el nombre del cliente",
        "ORDER_SIN_NOMBRE_CLIENTE",
      );
    }
  }
}
