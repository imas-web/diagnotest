-- ============================================================
-- 0041 — Alerta de cobranza por veterinaria
-- ============================================================
-- Cobranzas necesita poder marcar "con esta veterinaria tenemos un
-- problema de cobro" y que el cadete lo vea de entrada al elegirla para
-- cargar un retiro nuevo — no bloquea la carga, solo avisa.
alter table veterinarias add column if not exists alerta_cobranza text;
alter table veterinarias add column if not exists alerta_cobranza_actualizada_en timestamptz;
alter table veterinarias add column if not exists alerta_cobranza_por uuid references profiles(id) on delete set null;
