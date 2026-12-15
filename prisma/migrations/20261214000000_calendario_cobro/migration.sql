CREATE TABLE "CalendarioCobro" (
    "empleadoId" TEXT NOT NULL,
    "dia1" INTEGER NOT NULL,
    "dia2" INTEGER NOT NULL,
    "ultimoCobro" VARCHAR(10),
    "autorId" TEXT NOT NULL,
    "autorNombre" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CalendarioCobro_pkey" PRIMARY KEY ("empleadoId")
);

ALTER TABLE "CalendarioCobro" ADD CONSTRAINT "CalendarioCobro_empleadoId_fkey" FOREIGN KEY ("empleadoId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- El periodo pasa de "YYYY-MM-1|2" a su día de cobro: 1 → el 15, 2 → fin de mes.
CREATE FUNCTION pg_temp.periodo_a_fecha(p TEXT) RETURNS TEXT AS $$
  SELECT CASE
    WHEN p ~ '^\d{4}-\d{2}-1$' THEN substr(p, 1, 8) || '15'
    WHEN p ~ '^\d{4}-\d{2}-2$' THEN to_char((to_date(substr(p, 1, 7) || '-01', 'YYYY-MM-DD') + INTERVAL '1 month' - INTERVAL '1 day'), 'YYYY-MM-DD')
    ELSE p
  END
$$ LANGUAGE SQL IMMUTABLE;

UPDATE "PagoQuincena" SET
  "periodo" = pg_temp.periodo_a_fecha("periodo"),
  "snapshot" = "snapshot" || jsonb_build_object(
    'periodo', pg_temp.periodo_a_fecha("snapshot"->>'periodo'),
    'ajustes', COALESCE((
      SELECT jsonb_agg(a || jsonb_build_object('periodo', pg_temp.periodo_a_fecha(a->>'periodo')))
      FROM jsonb_array_elements("snapshot"->'ajustes') a
    ), '[]'::jsonb),
    'ajustesAplicados', COALESCE((
      SELECT jsonb_object_agg(pg_temp.periodo_a_fecha(k), v)
      FROM jsonb_each("snapshot"->'ajustesAplicados') AS e(k, v)
    ), '{}'::jsonb)
  );
