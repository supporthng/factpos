-- =====================================================================
-- 0185 · AutoPaint · cotización por piezas y servicios, y órdenes de trabajo por etapas
--   · ap_cotizaciones / ap_cotizacion_items: lo que se cobra por pieza o servicio (subtotal + ITBIS = total) y el anticipo sugerido.
--     Estados: BORRADOR → APROBADA (crea la orden) o RECHAZADA.
--   · ap_ordenes: la orden de trabajo del vehículo. Etapas: PENDIENTE → DESABOLLADURA → PREPARACION → PINTURA → TERMINACION → LISTO → ENTREGADO.
--   · ap_orden_etapas: cada paso por una etapa (quién, cuándo entró y cuándo salió).
--   Tablas propias de AutoPaint: no toca ninguna existente.
-- =====================================================================
CREATE TABLE IF NOT EXISTS ap_cotizaciones (
    id            UUID PRIMARY KEY,
    empresa_id    UUID NOT NULL REFERENCES empresas(id),
    numero        BIGINT NOT NULL,
    vehiculo_id   UUID NOT NULL REFERENCES ap_vehiculos(id),
    recepcion_id  UUID REFERENCES ap_recepciones(id),
    estado        VARCHAR(10) NOT NULL DEFAULT 'BORRADOR' CHECK (estado IN ('BORRADOR','APROBADA','RECHAZADA')),
    valida_hasta  DATE,
    itbis_pct     NUMERIC(5,2) NOT NULL DEFAULT 18 CHECK (itbis_pct BETWEEN 0 AND 100),
    anticipo_pct  NUMERIC(5,2) NOT NULL DEFAULT 40 CHECK (anticipo_pct BETWEEN 0 AND 100),
    subtotal      NUMERIC(14,2) NOT NULL DEFAULT 0,
    itbis         NUMERIC(14,2) NOT NULL DEFAULT 0,
    total         NUMERIC(14,2) NOT NULL DEFAULT 0,
    usuario_id    UUID REFERENCES usuarios(id),
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (empresa_id, numero)
);
CREATE INDEX IF NOT EXISTS ix_ap_cot_vehiculo ON ap_cotizaciones (vehiculo_id, creado_en DESC);

CREATE TABLE IF NOT EXISTS ap_cotizacion_items (
    id            UUID PRIMARY KEY,
    cotizacion_id UUID NOT NULL REFERENCES ap_cotizaciones(id) ON DELETE CASCADE,
    servicio      VARCHAR(80) NOT NULL,
    pieza         VARCHAR(60),
    tipo          VARCHAR(14) NOT NULL DEFAULT 'PINTURA' CHECK (tipo IN ('PINTURA','DESABOLLADURA','MANO_OBRA','REPUESTO','PULIDO')),
    importe       NUMERIC(14,2) NOT NULL CHECK (importe >= 0),
    orden         SMALLINT NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS ix_ap_cot_items ON ap_cotizacion_items (cotizacion_id, orden);

CREATE TABLE IF NOT EXISTS ap_ordenes (
    id             UUID PRIMARY KEY,
    empresa_id     UUID NOT NULL REFERENCES empresas(id),
    numero         BIGINT NOT NULL,
    vehiculo_id    UUID NOT NULL REFERENCES ap_vehiculos(id),
    recepcion_id   UUID REFERENCES ap_recepciones(id),
    cotizacion_id  UUID REFERENCES ap_cotizaciones(id),
    etapa          VARCHAR(14) NOT NULL DEFAULT 'PENDIENTE' CHECK (etapa IN ('PENDIENTE','DESABOLLADURA','PREPARACION','PINTURA','TERMINACION','LISTO','ENTREGADO')),
    prioridad      VARCHAR(5) NOT NULL DEFAULT 'MEDIA' CHECK (prioridad IN ('ALTA','MEDIA','BAJA')),
    responsable    VARCHAR(80),
    trabajo        TEXT,
    fecha_prometida DATE,
    total          NUMERIC(14,2) NOT NULL DEFAULT 0,
    creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
    entregada_en   TIMESTAMPTZ,
    UNIQUE (empresa_id, numero)
);
CREATE INDEX IF NOT EXISTS ix_ap_ordenes_etapa ON ap_ordenes (empresa_id, etapa, creado_en DESC);

CREATE TABLE IF NOT EXISTS ap_orden_etapas (
    id          UUID PRIMARY KEY,
    orden_id    UUID NOT NULL REFERENCES ap_ordenes(id) ON DELETE CASCADE,
    etapa       VARCHAR(14) NOT NULL,
    responsable VARCHAR(80),
    entro_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
    salio_en    TIMESTAMPTZ,
    usuario_id  UUID REFERENCES usuarios(id)
);
CREATE INDEX IF NOT EXISTS ix_ap_orden_etapas ON ap_orden_etapas (orden_id, entro_en);
