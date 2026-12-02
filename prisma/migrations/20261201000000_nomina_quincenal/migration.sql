-- AlterTable
ALTER TABLE "PrintJob" ADD COLUMN     "pagoQuincenaId" TEXT;

-- CreateTable
CREATE TABLE "FichaNomina" (
    "id" TEXT NOT NULL,
    "empleadoId" TEXT NOT NULL,
    "vigenteDesde" VARCHAR(10) NOT NULL,
    "sueldoMensual" DECIMAL(10,2) NOT NULL,
    "horario" JSONB NOT NULL,
    "activa" BOOLEAN NOT NULL,
    "autorId" TEXT NOT NULL,
    "autorNombre" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FichaNomina_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NovedadAsistencia" (
    "id" TEXT NOT NULL,
    "empleadoId" TEXT NOT NULL,
    "fecha" VARCHAR(10) NOT NULL,
    "tipo" TEXT NOT NULL,
    "entradaReal" VARCHAR(5),
    "salidaReal" VARCHAR(5),
    "motivo" TEXT,
    "reemplazaId" TEXT,
    "autorId" TEXT NOT NULL,
    "autorNombre" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NovedadAsistencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PagoQuincena" (
    "id" TEXT NOT NULL,
    "empleadoId" TEXT NOT NULL,
    "empleadoNombre" TEXT NOT NULL,
    "periodo" VARCHAR(10) NOT NULL,
    "base" DECIMAL(10,2) NOT NULL,
    "extras" DECIMAL(10,2) NOT NULL,
    "tiempoDescontado" DECIMAL(10,2) NOT NULL,
    "faltas" DECIMAL(10,2) NOT NULL,
    "totalAjustes" DECIMAL(10,2) NOT NULL,
    "descuentoDeuda" DECIMAL(10,2) NOT NULL,
    "neto" DECIMAL(10,2) NOT NULL,
    "montoCaja" DECIMAL(10,2) NOT NULL,
    "montoFuera" DECIMAL(10,2) NOT NULL,
    "notaFuera" TEXT,
    "snapshot" JSONB NOT NULL,
    "calculoHash" TEXT NOT NULL,
    "liquidacionId" TEXT,
    "retiroId" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'pagado',
    "autorId" TEXT NOT NULL,
    "autorNombre" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "revertidoPorNombre" TEXT,
    "razonReverso" TEXT,
    "revertidoAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PagoQuincena_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FichaNomina_empleadoId_idx" ON "FichaNomina"("empleadoId");

-- CreateIndex
CREATE UNIQUE INDEX "FichaNomina_empleadoId_vigenteDesde_key" ON "FichaNomina"("empleadoId", "vigenteDesde");

-- CreateIndex
CREATE UNIQUE INDEX "NovedadAsistencia_idempotencyKey_key" ON "NovedadAsistencia"("idempotencyKey");

-- CreateIndex
CREATE INDEX "NovedadAsistencia_empleadoId_fecha_idx" ON "NovedadAsistencia"("empleadoId", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "PagoQuincena_liquidacionId_key" ON "PagoQuincena"("liquidacionId");

-- CreateIndex
CREATE UNIQUE INDEX "PagoQuincena_retiroId_key" ON "PagoQuincena"("retiroId");

-- CreateIndex
CREATE UNIQUE INDEX "PagoQuincena_idempotencyKey_key" ON "PagoQuincena"("idempotencyKey");

-- CreateIndex
CREATE INDEX "PagoQuincena_empleadoId_periodo_idx" ON "PagoQuincena"("empleadoId", "periodo");

-- CreateIndex
CREATE INDEX "PrintJob_pagoQuincenaId_createdAt_idx" ON "PrintJob"("pagoQuincenaId", "createdAt");

-- AddForeignKey
ALTER TABLE "PrintJob" ADD CONSTRAINT "PrintJob_pagoQuincenaId_fkey" FOREIGN KEY ("pagoQuincenaId") REFERENCES "PagoQuincena"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FichaNomina" ADD CONSTRAINT "FichaNomina_empleadoId_fkey" FOREIGN KEY ("empleadoId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NovedadAsistencia" ADD CONSTRAINT "NovedadAsistencia_empleadoId_fkey" FOREIGN KEY ("empleadoId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NovedadAsistencia" ADD CONSTRAINT "NovedadAsistencia_reemplazaId_fkey" FOREIGN KEY ("reemplazaId") REFERENCES "NovedadAsistencia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PagoQuincena" ADD CONSTRAINT "PagoQuincena_empleadoId_fkey" FOREIGN KEY ("empleadoId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PagoQuincena" ADD CONSTRAINT "PagoQuincena_liquidacionId_fkey" FOREIGN KEY ("liquidacionId") REFERENCES "LiquidacionEmpleado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PagoQuincena" ADD CONSTRAINT "PagoQuincena_retiroId_fkey" FOREIGN KEY ("retiroId") REFERENCES "RetiroCaja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Un solo pago vigente por empleado y quincena (los revertidos no cuentan).
CREATE UNIQUE INDEX "PagoQuincena_empleado_periodo_pagado" ON "PagoQuincena"("empleadoId", "periodo") WHERE "estado" = 'pagado';

-- Ampliar el origen exclusivo del PrintJob con el comprobante de pago de quincena.
ALTER TABLE "PrintJob" DROP CONSTRAINT "PrintJob_origen_check";
ALTER TABLE "PrintJob" ADD CONSTRAINT "PrintJob_origen_check" CHECK (
  num_nonnulls("ordenId", "retiroId", "liquidacionId", "pagoQuincenaId") = 1
  AND ("retiroId" IS NULL OR "type"::text = 'CASH_WITHDRAWAL')
  AND ("ordenId" IS NULL OR "type"::text <> 'CASH_WITHDRAWAL')
  AND ("liquidacionId" IS NULL OR "type"::text = 'EMPLOYEE_RECEIPT')
  AND ("pagoQuincenaId" IS NULL OR "type"::text = 'EMPLOYEE_RECEIPT'));
