-- =====================================================================
-- 0195 · Vales de crédito (boutique): lo devuelto no sale en efectivo, queda como vale para otra prenda
--   · vales_config : plazo (días) que tiene el cliente para usar el vale; cada empresa fija el suyo.
--   · vales_credito: el vale (código para escanear, monto, saldo, vence_en). Se crea al devolver mercancía.
--   · vale_usos    : cada vez que se aplica a una venta (inmutable). El saldo baja con cada uso.
--   Tablas nuevas: no cambian nada de lo que ya existe.
-- =====================================================================
CREATE TABLE vales_config (
    empresa_id  UUID PRIMARY KEY REFERENCES empresas(id),
    plazo_dias  INTEGER NOT NULL DEFAULT 30 CHECK (plazo_dias BETWEEN 1 AND 365)
);

CREATE TABLE vales_credito (
    id               UUID PRIMARY KEY,
    empresa_id       UUID NOT NULL REFERENCES empresas(id),
    sucursal_id      UUID NOT NULL REFERENCES sucursales(id),
    codigo           VARCHAR(20) NOT NULL,
    monto            NUMERIC(14,2) NOT NULL CHECK (monto > 0),
    saldo            NUMERIC(14,2) NOT NULL CHECK (saldo >= 0 AND saldo <= monto),
    venta_origen_id  UUID REFERENCES ventas(id),     -- la factura de la que se devolvió
    nota_credito_id  UUID REFERENCES ventas(id),     -- la nota de crédito que lo originó
    cliente_id       UUID REFERENCES clientes(id),
    vence_en         DATE NOT NULL,
    creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (empresa_id, codigo)
);

CREATE TABLE vale_usos (
    id           UUID PRIMARY KEY,
    vale_id      UUID NOT NULL REFERENCES vales_credito(id),
    venta_id     UUID NOT NULL REFERENCES ventas(id),
    sucursal_id  UUID NOT NULL REFERENCES sucursales(id),
    monto        NUMERIC(14,2) NOT NULL CHECK (monto > 0),
    creado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_vale_usos ON vale_usos (vale_id);
CREATE TRIGGER tr_vale_usos_inmutable BEFORE UPDATE OR DELETE ON vale_usos FOR EACH ROW EXECUTE FUNCTION fn_inmutable();
