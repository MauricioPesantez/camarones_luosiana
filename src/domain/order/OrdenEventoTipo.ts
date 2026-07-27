/**
 * Tipos de evento del Historial_Orden (R23.1).
 *
 * Cubre todo lo que puede pasarle a una orden a lo largo de su vida. Los tipos
 * de cortesías (`CORTESIA_*`) y de aprobación sin stock (`APROBACION_*`) se
 * declaran ya aunque sus casos de uso lleguen en fases posteriores (F4, F1.4):
 * tenerlos aquí evita cambiar el enum —y su columna— cuando esos flujos emitan
 * sus eventos.
 */
export enum OrdenEventoTipo {
  /** La orden se creó (R23.1). */
  CREACION = "CREACION",
  /** Cambió el Estado_Orden por una transición de la máquina (R6, R23.1). */
  CAMBIO_ESTADO = "CAMBIO_ESTADO",
  /** Se agregó una línea a la orden (R5.1, R23.1). */
  ITEM_AGREGADO = "ITEM_AGREGADO",
  /** Se quitó una línea de la orden (R5.1, R23.1). */
  ITEM_QUITADO = "ITEM_QUITADO",
  /** Cambió la cantidad u observación de una línea (R5.6, R23.1). */
  ITEM_CANTIDAD = "ITEM_CANTIDAD",
  /** Se modificó una orden ya enviada a cocina, con razón (R22, R23.1). */
  MODIFICACION = "MODIFICACION",
  /** Se registró el cobro de la orden (R9, R23.1). */
  COBRO = "COBRO",
  /** Se canceló la orden (R7, R23.1). */
  CANCELACION = "CANCELACION",
  /** Se aplicó una cortesía (R23.1; caso de uso en F4). */
  CORTESIA_APLICADA = "CORTESIA_APLICADA",
  /** Se retiró una cortesía (R23.1; caso de uso en F4). */
  CORTESIA_RETIRADA = "CORTESIA_RETIRADA",
  /** Se solicitó aprobación de una orden sin stock (R21, R23.1; F1.4). */
  APROBACION_SOLICITADA = "APROBACION_SOLICITADA",
  /** Se aprobó una orden sin stock (R21, R23.1; F1.4). */
  APROBACION_CONCEDIDA = "APROBACION_CONCEDIDA",
  /** Se rechazó una orden sin stock (R21, R23.1; F1.4). */
  APROBACION_RECHAZADA = "APROBACION_RECHAZADA",
}
