-- FactPOS Discoteca: recetas de tragos y cócteles en ml y conciliación de botellas abiertas (apertura, consumo teórico y cierre).
-- Aditivo y solo de control: no cambia cómo se descuenta el inventario al vender; compara lo vendido con lo que realmente queda en las botellas.
CREATE TABLE disco_recetas (
    id               UUID PRIMARY KEY,
    empresa_id       UUID NOT NULL REFERENCES empresas(id),
    presentacion_id  UUID NOT NULL REFERENCES presentaciones(id),      -- el trago o cóctel que se vende
    nombre           VARCHAR(80) NOT NULL,
    activo           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (empresa_id, presentacion_id)
);
CREATE TABLE disco_receta_items (
    receta_id                UUID NOT NULL REFERENCES disco_recetas(id) ON DELETE CASCADE,
    ingrediente_presentacion_id UUID NOT NULL REFERENCES presentaciones(id),  -- la botella de la que sale (su volumen es productos.volumen_ml)
    ml                       NUMERIC(10,2) NOT NULL CHECK (ml > 0),
    PRIMARY KEY (receta_id, ingrediente_presentacion_id)
);
-- Lo que hay realmente en las botellas abiertas al empezar y al terminar la noche (ml)
CREATE TABLE disco_conteo_ml (
    id               UUID PRIMARY KEY,
    evento_id        UUID NOT NULL REFERENCES disco_eventos(id),
    presentacion_id  UUID NOT NULL REFERENCES presentaciones(id),
    momento          VARCHAR(8) NOT NULL CHECK (momento IN ('APERTURA','CIERRE')),
    ml               NUMERIC(12,2) NOT NULL CHECK (ml >= 0),
    usuario_id       UUID REFERENCES usuarios(id),
    creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (evento_id, presentacion_id, momento)
);
