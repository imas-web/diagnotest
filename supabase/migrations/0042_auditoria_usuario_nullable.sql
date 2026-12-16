-- ============================================================
-- 0042 — auditoria.usuario_id nullable (acciones automáticas)
-- ============================================================
-- La sincronización automática del maestro de veterinarias (cron diario) no
-- la dispara ninguna persona — no hay un usuario_id real para asociarle.
alter table auditoria alter column usuario_id drop not null;
