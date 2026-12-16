-- =====================================================================
-- 0184 · Módulo TALLER (talleres de pintura y desabolladura · edición FactPOS Autopaint)
--   · El vehículo usa la misma ficha que el lavado (lavado_vehiculos: placa, marca, modelo, color y dueño).
--   · taller_trabajos: los tipos de trabajo que se cotizan (desabolladura, pintura, pulido, cambio de pieza…). Cada uno apunta a
--     un servicio del catálogo de productos: así la factura, el ITBIS y el comprobante funcionan como en cualquier venta. El de
--     clase DEDUCIBLE es el que se le factura al cliente cuando el trabajo lo paga una aseguradora. `comision_pct` es lo que gana el
--     técnico sobre el precio de cada partida que hace.
--   · taller_tecnicos: desabolladores, pintores, pulidores…
--   · taller_aseguradoras: a quién se le factura lo que cubre el seguro (un cliente del sistema, con su RNC).
--   · taller_ordenes: la orden del vehículo: RECIBIDO → COTIZADO → APROBADO → DESABOLLADURA → PREPARACION → PINTURA → PULIDO →
--     LISTO → ENTREGADO (o CANCELADO). Las partidas (pieza, trabajo y precio) viven en la orden.
--   · taller_fotos: fotos del vehículo (al recibirlo, durante el trabajo y al entregarlo).
--   · taller_materiales: pintura, masilla, lija… que se gastó en la orden (sale del inventario; su costo da la ganancia de la orden).
--   · taller_comisiones: lo que gana cada técnico por orden; se acumula al quedar LISTO y se liquida después.
--   Es operación de la sucursal (no se sincroniza). Solo aplica a empresas con el módulo TALLER.
--   · empresas.modulos_extra: su CHECK (de la 0150) solo aceptaba MESAS y LAVADO; SALON, GOMERA y BOUTIQUE fallaban al encenderse.
--     Ahora acepta todos los módulos, TALLER incluido.
-- =====================================================================
ALTER TABLE empresas DROP CONSTRAINT IF EXISTS empresas_modulos_extra_check;
ALTER TABLE empresas ADD CONSTRAINT empresas_modulos_extra_check
    CHECK (modulos_extra <@ ARRAY['MESAS','LAVADO','SALON','GOMERA','BOUTIQUE','TALLER']::TEXT[]);

CREATE TABLE IF NOT EXISTS taller_trabajos (
    id              UUID PRIMARY KEY,
    empresa_id      UUID NOT NULL REFERENCES empresas(id),
    nombre          VARCHAR(60) NOT NULL,
    clase           VARCHAR(10) NOT NULL DEFAULT 'TRABAJO' CHECK (clase IN ('TRABAJO','DEDUCIBLE')),
    presentacion_id UUID NOT NULL REFERENCES presentaciones(id),
    comision_pct    NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (comision_pct >= 0 AND comision_pct <= 100),
    orden           SMALLINT NOT NULL DEFAULT 0,
    activo          BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (empresa_id, nombre)
);

CREATE TABLE IF NOT EXISTS taller_tecnicos (
    id          UUID PRIMARY KEY,
    empresa_id  UUID NOT NULL REFERENCES empresas(id),
    nombre      VARCHAR(80) NOT NULL,
    oficio      VARCHAR(40),                 -- Desabollador, Pintor, Pulidor, Mecánico…
    telefono    VARCHAR(30),
    activo      BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (empresa_id, nombre)
);

CREATE TABLE IF NOT EXISTS taller_aseguradoras (
    id          UUID PRIMARY KEY,
    empresa_id  UUID NOT NULL REFERENCES empresas(id),
    nombre      VARCHAR(80) NOT NULL,
    cliente_id  UUID REFERENCES clientes(id),   -- a quién se factura (RNC de la aseguradora)
    telefono    VARCHAR(30),
    contacto    VARCHAR(80),                    -- ajustador o encargado de reclamos
    activo      BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (empresa_id, nombre)
);

CREATE TABLE IF NOT EXISTS taller_ordenes (
    id              UUID PRIMARY KEY,
    sucursal_id     UUID NOT NULL REFERENCES sucursales(id),
    numero          BIGINT NOT NULL,
    etapa           VARCHAR(14) NOT NULL DEFAULT 'RECIBIDO' CHECK (etapa IN
                      ('RECIBIDO','COTIZADO','APROBADO','DESABOLLADURA','PREPARACION','PINTURA','PULIDO','LISTO','ENTREGADO','CANCELADO')),
    vehiculo_id     UUID NOT NULL REFERENCES lavado_vehiculos(id),
    cliente_id      UUID REFERENCES clientes(id),
    placa           VARCHAR(12) NOT NULL,
    vehiculo        TEXT NOT NULL,                  -- «Toyota Corolla · gris» (copia al recibirlo)
    telefono        VARCHAR(30),
    kilometraje     INTEGER CHECK (kilometraje IS NULL OR kilometraje >= 0),
    combustible     VARCHAR(10),                    -- nivel al recibirlo: VACIO, 1/4, 1/2, 3/4, LLENO
    danos           TEXT,                           -- lo que trae el vehículo, según el cliente
    -- Seguro: si lo paga una aseguradora, el cliente paga el deducible y la aseguradora el resto
    aseguradora_id  UUID REFERENCES taller_aseguradoras(id),
    reclamo         VARCHAR(40),
    deducible       NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (deducible >= 0),
    partidas        JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{id, pieza, trabajoId, trabajo, descripcion, presentacionId, precio, tecnicoId}]
    tecnico_id      UUID REFERENCES taller_tecnicos(id), -- encargado de la orden
    promesa         DATE,                           -- fecha prometida de entrega
    notas           TEXT,
    aprobada_por    VARCHAR(80),                    -- «El cliente», «Seguros Universal · ajustador Pérez»
    recibido_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
    cotizado_en     TIMESTAMPTZ,
    aprobado_en     TIMESTAMPTZ,
    listo_en        TIMESTAMPTZ,
    entregado_en    TIMESTAMPTZ,
    venta_id        UUID REFERENCES ventas(id),     -- factura al cliente (todo, o el deducible)
    venta_seguro_id UUID REFERENCES ventas(id),     -- factura a la aseguradora
    creada_por      UUID REFERENCES usuarios(id),
    UNIQUE (sucursal_id, numero)
);
CREATE INDEX IF NOT EXISTS ix_taller_ordenes_etapa ON taller_ordenes (sucursal_id, etapa, recibido_en DESC);
CREATE INDEX IF NOT EXISTS ix_taller_ordenes_vehiculo ON taller_ordenes (vehiculo_id);

CREATE TABLE IF NOT EXISTS taller_fotos (
    id          UUID PRIMARY KEY,
    orden_id    UUID NOT NULL REFERENCES taller_ordenes(id) ON DELETE CASCADE,
    momento     VARCHAR(10) NOT NULL DEFAULT 'RECIBIDO' CHECK (momento IN ('RECIBIDO','PROCESO','ENTREGA')),
    nota        VARCHAR(120),
    imagen      TEXT NOT NULL CHECK (imagen LIKE 'data:image/%' AND length(imagen) <= 400000),
    creada_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_taller_fotos_orden ON taller_fotos (orden_id, creada_en);

CREATE TABLE IF NOT EXISTS taller_materiales (
    id          UUID PRIMARY KEY,
    orden_id    UUID NOT NULL REFERENCES taller_ordenes(id),
    producto_id UUID NOT NULL REFERENCES productos(id),
    cantidad    NUMERIC(14,3) NOT NULL CHECK (cantidad > 0),
    costo       NUMERIC(14,4) NOT NULL DEFAULT 0,   -- costo unitario al momento de usarlo
    ajuste_id   UUID,                               -- el ajuste de inventario que lo descontó
    creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
    creado_por  UUID REFERENCES usuarios(id)
);
CREATE INDEX IF NOT EXISTS ix_taller_materiales_orden ON taller_materiales (orden_id);

CREATE TABLE IF NOT EXISTS taller_comisiones (
    id          UUID PRIMARY KEY,
    orden_id    UUID NOT NULL REFERENCES taller_ordenes(id),
    tecnico_id  UUID NOT NULL REFERENCES taller_tecnicos(id),
    monto       NUMERIC(14,2) NOT NULL CHECK (monto >= 0),
    creada_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
    pagada_en   TIMESTAMPTZ,
    pagada_por  UUID REFERENCES usuarios(id),
    UNIQUE (orden_id, tecnico_id)
);
CREATE INDEX IF NOT EXISTS ix_taller_comisiones_tecnico ON taller_comisiones (tecnico_id, pagada_en);
