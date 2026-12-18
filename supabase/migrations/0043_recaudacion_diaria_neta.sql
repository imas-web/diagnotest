-- La vista sumaba TODO lo cobrado (efectivo + digital) sin restar los gastos
-- del recorrido, así que el "Total" de la planilla de Sheets nunca coincidía
-- con el efectivo real en mano del cadete. Ahora replica la misma fórmula
-- que ya usa Control de Caja (ver ControlCaja.tsx / caja/page.tsx):
--   efectivo esperado = retiros en efectivo (sin duplicados sospechosos)
--                        − gastos no invalidados (incluye lo que el cadete
--                          declaró como sobra/falta al contar su caja)
create or replace view public.vista_recaudacion_diaria as
select
  t.fecha_operativa,
  t.cadete,
  sum(t.efectivo) - sum(t.gasto) as recaudado
from (
  select
    r.fecha_operativa,
    p.nombre as cadete,
    r.importe_declarado as efectivo,
    0::numeric as gasto
  from retiros r
  join personal p on p.id = r.personal_id
  where r.anulado = false
    and r.estado <> 'duplicado_sospechoso'
    and r.metodo_pago = 'efectivo'

  union all

  select
    g.fecha_operativa,
    p.nombre as cadete,
    0::numeric as efectivo,
    g.monto as gasto
  from gastos g
  join personal p on p.id = g.personal_id
  where g.invalidada_en is null
) t
group by t.fecha_operativa, t.cadete;

revoke all on public.vista_recaudacion_diaria from anon, authenticated;
grant select on public.vista_recaudacion_diaria to service_role;
