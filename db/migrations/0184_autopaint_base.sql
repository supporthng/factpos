-- =====================================================================
-- 0184 · AutoPaint (talleres de desabolladura y pintura) · base
--   · tipo de negocio AUTOPAINT (los demás tipos no cambian)
--   · ap_vehiculos: el vehículo del cliente (placa, chasis, marca, modelo, año, color), único por placa en la empresa
--   · ap_recepciones: la recepción del vehículo en el taller (cliente, combustible, kilometraje, fecha prometida,
--     accesorios, aseguradora, observaciones y la firma de quien lo entrega). Estados: BORRADOR → RECIBIDA → (después, la orden)
--   · ap_danos: cada daño marcado en la carrocería (pieza, tipo y nota)
--   Todo es propio de AutoPaint: ninguna tabla existente se toca, salvo la lista de tipos permitidos de «empresas».
-- =====================================================================
ALTER TABLE empresas DROP CONSTRAINT IF EXISTS empresas_tipo_negocio_check;
ALTER TABLE empresas ADD CONSTRAINT empresas_tipo_negocio_check
    CHECK (tipo_negocio IN ('TIENDA','RESTAURANTE','BAR','DISCOTECA','COMIDA_RAPIDA','MUEBLERIA','FARMACIA','AUTOPAINT'));

CREATE TABLE IF NOT EXISTS ap_vehiculos (
    id            UUID PRIMARY KEY,
    empresa_id    UUID NOT NULL REFERENCES empresas(id),
    placa         VARCHAR(15) NOT NULL,
    chasis        VARCHAR(30),
    marca         VARCHAR(40) NOT NULL,
    modelo        VARCHAR(40) NOT NULL,
    anio          SMALLINT CHECK (anio BETWEEN 1950 AND 2100),
    color         VARCHAR(40),
    cliente_id    UUID REFERENCES clientes(id),
    propietario   VARCHAR(120),
    documento     VARCHAR(20),                 -- cédula o RNC del propietario
    telefono      VARCHAR(30),
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (empresa_id, placa)
);
CREATE INDEX IF NOT EXISTS ix_ap_vehiculos_chasis ON ap_vehiculos (empresa_id, chasis) WHERE chasis IS NOT NULL;

CREATE TABLE IF NOT EXISTS ap_recepciones (
    id             UUID PRIMARY KEY,
    empresa_id     UUID NOT NULL REFERENCES empresas(id),
    sucursal_id    UUID REFERENCES sucursales(id),
    numero         BIGINT NOT NULL,
    vehiculo_id    UUID NOT NULL REFERENCES ap_vehiculos(id),
    estado         VARCHAR(10) NOT NULL DEFAULT 'BORRADOR' CHECK (estado IN ('BORRADOR','RECIBIDA','CANCELADA')),
    combustible    VARCHAR(8) NOT NULL DEFAULT 'MEDIO' CHECK (combustible IN ('VACIO','CUARTO','MEDIO','TRES_CUARTOS','LLENO')),
    kilometraje    INTEGER CHECK (kilometraje IS NULL OR kilometraje >= 0),
    fecha_prometida DATE,
    aseguradora    VARCHAR(80),
    accesorios     TEXT[] NOT NULL DEFAULT '{}',
    observaciones  TEXT,
    firmado_por    VARCHAR(120),               -- quien entrega el vehículo y firma la recepción
    firmado_en     TIMESTAMPTZ,
    usuario_id     UUID REFERENCES usuarios(id),
    creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (empresa_id, numero)
);
CREATE INDEX IF NOT EXISTS ix_ap_recepciones_vehiculo ON ap_recepciones (vehiculo_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS ix_ap_recepciones_estado ON ap_recepciones (empresa_id, estado, creado_en DESC);

CREATE TABLE IF NOT EXISTS ap_danos (
    id            UUID PRIMARY KEY,
    recepcion_id  UUID NOT NULL REFERENCES ap_recepciones(id) ON DELETE CASCADE,
    pieza         VARCHAR(40) NOT NULL,        -- bonete, bumper delantero, puerta delantera izq., …
    tipo          VARCHAR(16) NOT NULL CHECK (tipo IN ('GOLPE','RAYON','ABOLLADURA','PIEZA_ROTA','PIEZA_FALTANTE')),
    servicio      VARCHAR(16) NOT NULL DEFAULT 'PINTURA' CHECK (servicio IN ('PINTURA','DESABOLLADURA','AMBOS','REPUESTO','PULIDO')),
    nota          VARCHAR(200),
    orden         SMALLINT NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS ix_ap_danos_recepcion ON ap_danos (recepcion_id, orden);
