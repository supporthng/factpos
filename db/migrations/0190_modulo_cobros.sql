-- 0190 · Módulo COBROS (Caja v2: aplicación aparte que solo cobra las ventas enviadas a la caja).
-- La restricción de empresas.modulos_extra (0150) solo admitía MESAS y LAVADO: SALON, GOMERA y BOUTIQUE tampoco
-- podían guardarse en una base creada con las migraciones. Se amplía con todos los módulos del código.
-- Solo AMPLÍA lo permitido: ninguna fila actual deja de cumplirla y los clientes no cambian.
ALTER TABLE empresas DROP CONSTRAINT IF EXISTS empresas_modulos_extra_check;
ALTER TABLE empresas ADD CONSTRAINT empresas_modulos_extra_check
    CHECK (modulos_extra <@ ARRAY['MESAS','LAVADO','SALON','GOMERA','BOUTIQUE','COBROS']::TEXT[]);
