-- Historial de la orden (R23): línea de tiempo inmutable por orden.
-- Aditiva: crea una tabla nueva, no toca datos existentes.
CREATE TABLE "OrdenEvento" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "rol" TEXT NOT NULL,
    "descripcion" TEXT NOT NULL,
    "itemAfectado" TEXT,
    "antes" TEXT,
    "despues" TEXT,
    "razon" TEXT,
    "impacto" DECIMAL(10,2),
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrdenEvento_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OrdenEvento_orderId_timestamp_idx" ON "OrdenEvento"("orderId", "timestamp");

ALTER TABLE "OrdenEvento" ADD CONSTRAINT "OrdenEvento_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrdenEvento" ADD CONSTRAINT "OrdenEvento_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
