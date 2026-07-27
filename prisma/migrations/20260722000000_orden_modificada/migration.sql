-- Marca de orden alterada después de salir a cocina (R22.4, R22.5).
-- Aditiva y con default: las órdenes existentes quedan como no modificadas,
-- que es lo correcto — nadie las tocó bajo esta regla.
ALTER TABLE "Order" ADD COLUMN "modificada" BOOLEAN NOT NULL DEFAULT false;
