-- =====================================================================
-- 0186 · AutoPaint · materiales consumidos por orden y costos para la rentabilidad
--   · ap_orden_materiales: cada material gastado en una orden (pintura, barniz, lija…). Sale del inventario como consumo interno
--     (el mismo ajuste que usan Lavado y Salón) y guarda el costo de ese momento, para que la rentabilidad no cambie si el costo sube después.
--   · ap_orden_costos: mano de obra, repuestos y otros costos de la orden.
--   Tablas propias de AutoPaint: no toca ninguna existente.
-- =====================================================================
CREATE TABLE IF NOT EXISTS ap_orden_materiales (
    id             UUID PRIMARY KEY,
    orden_id       UUID NOT NULL REFERENCES ap_ordenes(id) ON DELETE CASCADE,
    producto_id    UUID NOT NULL REFERENCES productos(id),
    sucursal_id    UUID NOT NULL REFERENCES sucursales(id),
    cantidad       NUMERIC(14,3) NOT NULL CHECK (cantidad > 0),
    costo_unitario NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (costo_unitario >= 0),
    ajuste_id      UUID REFERENCES ajustes_inventario(id),
    nota           VARCHAR(200),
    usuario_id     UUID REFERENCES usuarios(id),
    creado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_ap_orden_materiales ON ap_orden_materiales (orden_id, creado_en);

CREATE TABLE IF NOT EXISTS ap_orden_costos (
    orden_id    UUID PRIMARY KEY REFERENCES ap_ordenes(id) ON DELETE CASCADE,
    mano_obra   NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (mano_obra >= 0),
    repuestos   NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (repuestos >= 0),
    otros       NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (otros >= 0),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
