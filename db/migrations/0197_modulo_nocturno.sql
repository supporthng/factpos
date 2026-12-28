-- =====================================================================
-- 0197 · Módulo NOCTURNO (discotecas y bares nocturnos)
--   · disco_eventos: la «noche» (abre y cierra a mano porque cruza la medianoche), con aforo.
--   · disco_tipos_entrada: entrada general, VIP, lista, cortesía… Si cobra, apunta a un producto de tipo servicio (precio, ITBIS y
--     comprobante salen del catálogo como en cualquier venta); la cortesía no cobra.
--   · disco_ingresos: lo que pasa por la puerta (entra / sale) y, si se cobró, la venta por cobrar enviada a caja.
--   · disco_botellas: sobrante de botella guardado para otra noche, con vencimiento.
--   · disco_reservas: reservas de mesa con depósito y consumo mínimo.
--   Operación de la sucursal (no se sincroniza). Solo aplica a empresas con el módulo NOCTURNO; tablas nuevas, nada existente cambia.
-- =====================================================================
ALTER TABLE empresas DROP CONSTRAINT IF EXISTS empresas_modulos_extra_check;
ALTER TABLE empresas ADD CONSTRAINT empresas_modulos_extra_check
    CHECK (modulos_extra <@ ARRAY['MESAS', 'LAVADO', 'SALON', 'GOMERA', 'BOUTIQUE', 'COBROS', 'CELULARES', 'FERRETERIA', 'LAVANDERIA', 'NOCTURNO']::text[]);

CREATE TABLE disco_eventos (
    id           UUID PRIMARY KEY,
    sucursal_id  UUID NOT NULL REFERENCES sucursales(id),
    nombre       VARCHAR(80) NOT NULL,
    aforo        INTEGER NOT NULL DEFAULT 0 CHECK (aforo >= 0),          -- 0 = sin límite
    estado       VARCHAR(8) NOT NULL DEFAULT 'ABIERTO' CHECK (estado IN ('ABIERTO','CERRADO')),
    abierto_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
    cerrado_en   TIMESTAMPTZ,
    abierto_por  UUID REFERENCES usuarios(id)
);
CREATE UNIQUE INDEX disco_eventos_uno_abierto ON disco_eventos (sucursal_id) WHERE estado = 'ABIERTO';

CREATE TABLE disco_tipos_entrada (
    id               UUID PRIMARY KEY,
    empresa_id       UUID NOT NULL REFERENCES empresas(id),
    nombre           VARCHAR(60) NOT NULL,
    presentacion_id  UUID REFERENCES presentaciones(id),               -- NULL = no cobra (cortesía, lista)
    activo           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (empresa_id, nombre)
);

CREATE TABLE disco_ingresos (
    id               UUID PRIMARY KEY,
    evento_id        UUID NOT NULL REFERENCES disco_eventos(id),
    tipo_entrada_id  UUID REFERENCES disco_tipos_entrada(id),
    sentido          VARCHAR(5) NOT NULL DEFAULT 'ENTRA' CHECK (sentido IN ('ENTRA','SALE')),
    cantidad         INTEGER NOT NULL CHECK (cantidad BETWEEN 1 AND 500),
    por_cobrar_id    UUID,                                             -- venta enviada a caja por esta entrada
    usuario_id       UUID REFERENCES usuarios(id),
    creado_en        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX disco_ingresos_evento ON disco_ingresos (evento_id);
CREATE TRIGGER tr_disco_ingresos_inmutable BEFORE UPDATE OR DELETE ON disco_ingresos FOR EACH ROW EXECUTE FUNCTION fn_inmutable();

CREATE TABLE disco_botellas (
    id              UUID PRIMARY KEY,
    sucursal_id     UUID NOT NULL REFERENCES sucursales(id),
    numero          BIGINT NOT NULL,
    cliente_nombre  VARCHAR(80) NOT NULL,
    telefono        VARCHAR(30),
    botella         VARCHAR(80) NOT NULL,                              -- «Johnnie Walker Black», «Don Julio 70»…
    nivel           VARCHAR(4) NOT NULL CHECK (nivel IN ('1/4','1/2','3/4')),
    mesa            VARCHAR(30),
    guardada_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
    vence_el        DATE NOT NULL,
    estado          VARCHAR(10) NOT NULL DEFAULT 'GUARDADA' CHECK (estado IN ('GUARDADA','RETIRADA','DESCARTADA')),
    cerrada_en      TIMESTAMPTZ,
    notas           TEXT,
    creada_por      UUID REFERENCES usuarios(id),
    UNIQUE (sucursal_id, numero)
);

CREATE TABLE disco_reservas (
    id               UUID PRIMARY KEY,
    sucursal_id      UUID NOT NULL REFERENCES sucursales(id),
    numero           BIGINT NOT NULL,
    fecha            DATE NOT NULL,
    hora             VARCHAR(5),                                       -- «23:30»
    mesa             VARCHAR(30),
    nombre           VARCHAR(80) NOT NULL,
    telefono         VARCHAR(30),
    personas         INTEGER NOT NULL DEFAULT 1 CHECK (personas BETWEEN 1 AND 200),
    deposito         NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (deposito >= 0),
    forma_deposito   VARCHAR(15) CHECK (forma_deposito IN ('EFECTIVO','TARJETA','TRANSFERENCIA','OTRO')),
    consumo_minimo   NUMERIC(14,2) CHECK (consumo_minimo >= 0),
    botella          VARCHAR(120),                                     -- botella o paquete que pidió
    estado           VARCHAR(10) NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','LLEGO','NO_LLEGO','CANCELADA')),
    notas            TEXT,
    creada_por       UUID REFERENCES usuarios(id),
    creada_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (sucursal_id, numero)
);
CREATE INDEX disco_reservas_fecha ON disco_reservas (sucursal_id, fecha);
