-- =====================================================================
-- 0187 · AutoPaint · control de calidad, garantía y factura de la entrega
--   Se agregan tres columnas a ap_ordenes (tabla propia de AutoPaint): el control de calidad (lista de puntos revisados),
--   la garantía de la pintura y la factura con que se cobró y entregó el vehículo. No toca ninguna otra tabla.
-- =====================================================================
ALTER TABLE ap_ordenes ADD COLUMN IF NOT EXISTS control_calidad JSONB;
ALTER TABLE ap_ordenes ADD COLUMN IF NOT EXISTS garantia VARCHAR(120);
ALTER TABLE ap_ordenes ADD COLUMN IF NOT EXISTS venta_id UUID REFERENCES ventas(id);
CREATE INDEX IF NOT EXISTS ix_ap_ordenes_venta ON ap_ordenes (venta_id) WHERE venta_id IS NOT NULL;
