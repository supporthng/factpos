-- =====================================================================
-- 0182 · Solicitudes de anulación desde el celular (y desde la nube)
--   La anulación devuelve inventario y dinero y genera la nota de crédito, y eso solo lo hace el servidor de la sucursal.
--   Desde la nube se deja una solicitud; el servidor de la sucursal la recoge en su siguiente consulta, anula la factura
--   (con la misma función de siempre) y avisa el resultado. Solicitud sin ejecutar en 24 horas: vence.
--   Tabla nueva y aditiva: no cambia ninguna otra ni entra en las tablas que se sincronizan.
-- =====================================================================
CREATE TABLE IF NOT EXISTS anulaciones_solicitadas (
    id              UUID PRIMARY KEY,
    empresa_id      UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    sucursal_id     UUID NOT NULL REFERENCES sucursales(id) ON DELETE CASCADE,
    venta_id        UUID NOT NULL,
    motivo          VARCHAR(200) NOT NULL,
    solicitado_por  UUID NOT NULL REFERENCES usuarios(id),
    solicitado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
    estado          VARCHAR(10) NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','APLICADA','FALLIDA','CANCELADA','VENCIDA')),
    mensaje         VARCHAR(300),
    resuelto_en     TIMESTAMPTZ
);
-- Una sola solicitud pendiente por factura
CREATE UNIQUE INDEX IF NOT EXISTS uq_anulacion_pendiente ON anulaciones_solicitadas (venta_id) WHERE estado = 'PENDIENTE';
CREATE INDEX IF NOT EXISTS ix_anulaciones_sucursal ON anulaciones_solicitadas (sucursal_id, estado);
CREATE INDEX IF NOT EXISTS ix_anulaciones_venta ON anulaciones_solicitadas (venta_id, solicitado_en DESC);
