-- Aprobación de órdenes sin stock (R21).
-- Nuevo estado de orden + marca de aprobación + snapshot de faltantes.
-- Aditiva: el valor de enum y las columnas con default no tocan datos existentes.
ALTER TYPE "OrderStatus" ADD VALUE 'PENDIENTE_APROBACION' BEFORE 'ENVIADA_A_COCINA';

ALTER TABLE "Order" ADD COLUMN "aprobadaSinStock" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Order" ADD COLUMN "faltantes" JSONB;
