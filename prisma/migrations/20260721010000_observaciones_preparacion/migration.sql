-- R19: indicaciones de preparación por línea y para la orden completa.
-- El límite de 200 caracteres lo impone el dominio (`OrderItem.normalizarObservacion`).
ALTER TABLE "Order" ADD COLUMN "observacion" TEXT;

ALTER TABLE "OrderItem" ADD COLUMN "observacion" TEXT;
