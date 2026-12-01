-- Evita pedidos duplicados de Senby cuando llegan dos veces casi al mismo tiempo
-- (la API ya revisa antes de crear; este índice cubre la carrera entre dos clics).
--
-- COMO APLICARLO: SQL Editor de Supabase, DESPUÉS de desplegar el código.
-- NO usar `prisma db push` contra producción: Prisma no conoce índices parciales
-- y lo borraría.
--
-- Es aditivo. Solo cubre pedidos de Senby creados desde el momento en que se corre,
-- así los duplicados antiguos no impiden crearlo. Los anulados no cuentan.

-- ─── PASO 1: crear el índice ─────────────────────────────────────────────────
DO $$
BEGIN
  EXECUTE format(
    'CREATE UNIQUE INDEX IF NOT EXISTS orders_senby_external_unique
       ON orders ("storeId", "externalId")
       WHERE "storeId" = %L AND status <> ''CANCELLED'' AND "createdAt" >= %L::timestamp',
    'cmpanvuns000053f2gbs46t83',
    (now() AT TIME ZONE 'UTC')::text
  );
END $$;

-- ─── PASO 2 (solo lectura): comprobar ────────────────────────────────────────
SELECT indexname, indexdef FROM pg_indexes WHERE indexname = 'orders_senby_external_unique';
