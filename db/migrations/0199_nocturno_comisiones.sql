-- Comisión de meseros de la discoteca: un porcentaje por empresa (0 = sin comisión). El cálculo se hace al consultar, sobre las cuentas ya cobradas
-- de cada noche; no se guarda nada por mesero.
CREATE TABLE disco_config (
    empresa_id          UUID PRIMARY KEY REFERENCES empresas(id),
    comision_mesero_pct NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (comision_mesero_pct BETWEEN 0 AND 100)
);
