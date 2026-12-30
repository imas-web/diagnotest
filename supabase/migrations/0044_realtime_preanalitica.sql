-- Habilita Supabase Realtime para control_preanalitica: sin esto, la
-- suscripción del front (PreanaliticaBandeja) queda abierta pero nunca
-- recibe eventos, y la bandeja sigue dependiendo del refresco cada 30s
-- (ventana donde dos tablets con la misma ficha abierta se pueden pisar).
-- Ejecutar en el SQL Editor de Supabase.

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'control_preanalitica'
  ) then
    alter publication supabase_realtime add table control_preanalitica;
  end if;
end$$;
