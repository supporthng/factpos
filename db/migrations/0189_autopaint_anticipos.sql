-- =====================================================================
-- 0189 · AutoPaint · anticipos recibidos por orden
--   ap_anticipos: el dinero que el cliente adelanta al aprobar el trabajo. Es un registro de la orden (quién, cuánto, con qué y cuándo);
--   al cobrar y entregar, la factura lo descuenta como un pago ya recibido y solo se cobra el saldo. No se anula si la orden ya fue entregada.
--   Tabla propia de AutoPaint: no toca ninguna existente.
-- =====================================================================
CREATE TABLE IF NOT EXISTS ap_anticipos (
    id          UUID PRIMARY KEY,
    empresa_id  UUID NOT NULL REFERENCES empresas(id),
    orden_id    UUID NOT NULL REFERENCES ap_ordenes(id),
    monto       NUMERIC(14,2) NOT NULL CHECK (monto > 0),
    forma_pago  VARCHAR(14) NOT NULL CHECK (forma_pago IN ('EFECTIVO','TRANSFERENCIA','TARJETA','CHEQUE')),
    referencia  VARCHAR(60),
    usuario_id  UUID REFERENCES usuarios(id),
    anulado     BOOLEAN NOT NULL DEFAULT FALSE,
    creado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_ap_anticipos_orden ON ap_anticipos (orden_id) WHERE NOT anulado;
