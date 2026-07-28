-- Máquina de estados dependiente del canal (R6.4, R9.6, R9.7).
--
-- `EN_CAMINO` es el paso intermedio de DELIVERY entre `LISTA` y `ENTREGADA`:
-- la moto salió, pero todavía no llegó. Solo es alcanzable en ese canal; la
-- regla la hace cumplir el dominio (`Order.TRANSICIONES`), no la base.
--
-- `Order.listaEn` estampa el momento en que cocina marcó la orden `LISTA`
-- (R6.3). Es lo que alimenta el "Lista hace N min" de la lista de órdenes
-- activas, la compensación por que `SALON` ya no pase por `ENTREGADA`. Aparte
-- de `updatedAt` a propósito, por el mismo motivo que `enviadaACocinaEn`.
--
-- Aditiva: un valor de enum nuevo y una columna nulable. No toca ninguna fila.
ALTER TYPE "OrderStatus" ADD VALUE 'EN_CAMINO' BEFORE 'ENTREGADA';

ALTER TABLE "Order" ADD COLUMN "listaEn" TIMESTAMP(3);
