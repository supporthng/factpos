-- =====================================================================
-- 0188 · AutoPaint · fórmulas de color
--   · ap_formulas: el color (código del fabricante y nombre) y la cantidad base de la mezcla (1,000 ml por defecto).
--   · ap_formula_componentes: lo que lleva la mezcla base (base, pigmentos, diluyente…), cada uno un producto del inventario.
--   Preparar la mezcla de una orden gasta cada componente en proporción a lo que se prepara. Tablas propias: no toca ninguna existente.
-- =====================================================================
CREATE TABLE IF NOT EXISTS ap_formulas (
    id         UUID PRIMARY KEY,
    empresa_id UUID NOT NULL REFERENCES empresas(id),
    codigo     VARCHAR(30) NOT NULL,
    nombre     VARCHAR(80) NOT NULL,
    base_ml    NUMERIC(10,2) NOT NULL DEFAULT 1000 CHECK (base_ml > 0),
    activa     BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (empresa_id, codigo)
);
CREATE TABLE IF NOT EXISTS ap_formula_componentes (
    id          UUID PRIMARY KEY,
    formula_id  UUID NOT NULL REFERENCES ap_formulas(id) ON DELETE CASCADE,
    producto_id UUID NOT NULL REFERENCES productos(id),
    cantidad    NUMERIC(14,3) NOT NULL CHECK (cantidad > 0),   -- por la mezcla base, en la unidad del producto
    orden       SMALLINT NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS ix_ap_formula_comp ON ap_formula_componentes (formula_id, orden);
