-- =====================================================================
-- 0194 · Módulo FERRETERIA (ferreterías y materiales de construcción: entregas a la obra)
--   Solo amplía la lista de módulos que una empresa puede encender; no cambia ningún dato.
-- =====================================================================
ALTER TABLE empresas DROP CONSTRAINT IF EXISTS empresas_modulos_extra_check;
ALTER TABLE empresas ADD CONSTRAINT empresas_modulos_extra_check
    CHECK (modulos_extra <@ ARRAY['MESAS', 'LAVADO', 'SALON', 'GOMERA', 'BOUTIQUE', 'COBROS', 'CELULARES', 'FERRETERIA']::text[]);
