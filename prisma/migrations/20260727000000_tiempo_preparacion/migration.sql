-- Tiempo estimado y semáforo de cocina (R24).
-- `MenuItem.minutosPreparacion` lo define el administrador por plato (R24.1);
-- `Order.minutosEstimados` se congela al enviar a cocina (R24.2) y
-- `Order.enviadaACocinaEn` es el origen del cronómetro del KDS (R24.7), aparte
-- de `updatedAt` a propósito: cualquier actualización falsearía la métrica.
-- Aditiva: las tres columnas son nulables, así que no tocan datos existentes.
ALTER TABLE "MenuItem" ADD COLUMN "minutosPreparacion" INTEGER;

ALTER TABLE "Order" ADD COLUMN "minutosEstimados" INTEGER;
ALTER TABLE "Order" ADD COLUMN "enviadaACocinaEn" TIMESTAMP(3);
