-- Dirección y teléfono opcionales del comprador para la factura del SRI.
ALTER TABLE "Factura" ADD COLUMN "direccion" TEXT,
ADD COLUMN "telefono" TEXT;
