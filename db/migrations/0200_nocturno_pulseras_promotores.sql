-- Pulseras de consumo prepagadas (un vale de crédito recargable con su código en la pulsera) y promotores (comisión por mesa que llegó).
CREATE TABLE disco_pulseras (
    id              UUID PRIMARY KEY,
    sucursal_id     UUID NOT NULL REFERENCES sucursales(id),
    numero          BIGINT NOT NULL,
    vale_codigo     VARCHAR(20) NOT NULL UNIQUE,                    -- VAL-XXXXXXXX: lo que lleva la pulsera (código de barras); el saldo vive en vales_credito
    cliente_nombre  VARCHAR(80),
    creada_por      UUID REFERENCES usuarios(id),
    creada_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (sucursal_id, numero)
);

-- Cada carga de dinero a una pulsera (la primera y las recargas). Nada se edita ni se borra.
CREATE TABLE disco_recargas (
    id           UUID PRIMARY KEY,
    pulsera_id   UUID NOT NULL REFERENCES disco_pulseras(id),
    monto        NUMERIC(14,2) NOT NULL CHECK (monto > 0),
    forma_pago   VARCHAR(15) NOT NULL CHECK (forma_pago IN ('EFECTIVO','TARJETA','TRANSFERENCIA','OTRO')),
    usuario_id   UUID REFERENCES usuarios(id),
    creado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER tr_disco_recargas_inmutable BEFORE UPDATE OR DELETE ON disco_recargas FOR EACH ROW EXECUTE FUNCTION fn_inmutable();

CREATE TABLE disco_promotores (
    id             UUID PRIMARY KEY,
    empresa_id     UUID NOT NULL REFERENCES empresas(id),
    nombre         VARCHAR(80) NOT NULL,
    telefono       VARCHAR(30),
    comision_mesa  NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (comision_mesa >= 0),   -- lo que gana por cada mesa que llega
    activo         BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (empresa_id, nombre)
);
ALTER TABLE disco_reservas ADD COLUMN promotor_id UUID REFERENCES disco_promotores(id);
