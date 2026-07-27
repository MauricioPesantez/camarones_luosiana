-- R3.8: posición de presentación de las categorías del menú.
ALTER TABLE "Category" ADD COLUMN "orden" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "Category_orden_idx" ON "Category"("orden");
