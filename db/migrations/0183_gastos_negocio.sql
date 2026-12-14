-- =====================================================================
-- 0183 · Gastos del negocio (alquiler, luz, sueldos…)
--   Lista simple de lo que el negocio ya pagó: fecha, concepto, categoría, forma de pago y monto. No son cuentas por pagar.
--   Los retiros y gastos de la gaveta siguen en caja_movimientos y en el cuadre del turno; esta tabla es aparte.
--   Tabla nueva y aditiva: no cambia ninguna otra ni entra en las tablas que se sincronizan.
-- =====================================================================
CREATE TABLE IF NOT EXISTS gastos_negocio (
    id              UUID PRIMARY KEY,
    empresa_id      UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    fecha           DATE NOT NULL,
    concepto        VARCHAR(120) NOT NULL,
    categoria       VARCHAR(30) NOT NULL,
    forma_pago      VARCHAR(15) NOT NULL CHECK (forma_pago IN ('EFECTIVO','TRANSFERENCIA','TARJETA','CHEQUE')),
    monto           NUMERIC(14,2) NOT NULL CHECK (monto > 0),
    nota            VARCHAR(200),
    usuario_id      UUID REFERENCES usuarios(id),
    anulado         BOOLEAN NOT NULL DEFAULT FALSE,
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_gastos_negocio_empresa_fecha ON gastos_negocio (empresa_id, fecha DESC);
