-- CreateTable
CREATE TABLE "Factura" (
    "id" TEXT NOT NULL,
    "ordenId" TEXT NOT NULL,
    "ambiente" TEXT NOT NULL,
    "estab" VARCHAR(3) NOT NULL,
    "ptoEmi" VARCHAR(3) NOT NULL,
    "secuencial" INTEGER,
    "fechaEmision" VARCHAR(10),
    "codigoNumerico" VARCHAR(8),
    "claveAcceso" VARCHAR(49),
    "tipoIdentificacion" VARCHAR(2) NOT NULL,
    "identificacion" TEXT NOT NULL,
    "razonSocial" TEXT NOT NULL,
    "correo" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'SOLICITADA',
    "solicitud" JSONB,
    "importeTotal" DECIMAL(10,2),
    "mensajesSri" JSONB,
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "ultimoError" TEXT,
    "xmlAutorizado" TEXT,
    "fechaAutorizacion" TIMESTAMP(3),
    "correoEstado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "correoIntentos" INTEGER NOT NULL DEFAULT 0,
    "correoEnviadoAt" TIMESTAMP(3),
    "correoError" TEXT,
    "anularEnSri" BOOLEAN NOT NULL DEFAULT false,
    "anuladaEnSriAt" TIMESTAMP(3),
    "anuladaEnSriPor" TEXT,
    "solicitadaPorId" TEXT,
    "reservadaHasta" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Factura_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecuencialFactura" (
    "ambiente" TEXT NOT NULL,
    "estab" VARCHAR(3) NOT NULL,
    "ptoEmi" VARCHAR(3) NOT NULL,
    "ultimo" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SecuencialFactura_pkey" PRIMARY KEY ("ambiente","estab","ptoEmi")
);

-- CreateIndex
CREATE UNIQUE INDEX "Factura_ordenId_key" ON "Factura"("ordenId");

-- CreateIndex
CREATE UNIQUE INDEX "Factura_claveAcceso_key" ON "Factura"("claveAcceso");

-- CreateIndex
CREATE INDEX "Factura_estado_idx" ON "Factura"("estado");

-- CreateIndex
CREATE INDEX "Factura_correoEstado_idx" ON "Factura"("correoEstado");

-- CreateIndex
CREATE UNIQUE INDEX "Factura_ambiente_estab_ptoEmi_secuencial_key" ON "Factura"("ambiente", "estab", "ptoEmi", "secuencial");

-- AddForeignKey
ALTER TABLE "Factura" ADD CONSTRAINT "Factura_ordenId_fkey" FOREIGN KEY ("ordenId") REFERENCES "Orden"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
