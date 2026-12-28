-- =====================================================================
-- 0196 · Módulo LAVANDERIA (lavanderías y tintorerías: ropa por prenda o por libra)
--   · lavanderia_servicios: lo que se ofrece (lavado por libra, planchado por prenda, lavado en seco, edredón…). El precio sale del
--     catálogo (cada servicio apunta a una presentación de un producto de tipo servicio), así factura, ITBIS y comprobante funcionan
--     como en cualquier venta. `unidad` dice si se cobra por PRENDA, por LIBRA o por KILO.
--   · lavanderia_ordenes: el recibo de la ropa: RECIBIDO → EN_PROCESO → LISTO → ENTREGADO (o CANCELADO), con número por sucursal,
--     fecha prometida y la factura con que se cobró.
--   Es operación de la sucursal (no se sincroniza). Solo aplica a empresas con el módulo LAVANDERIA; tablas nuevas, no cambian nada existente.
-- =====================================================================
ALTER TABLE empresas DROP CONSTRAINT IF EXISTS empresas_modulos_extra_check;
ALTER TABLE empresas ADD CONSTRAINT empresas_modulos_extra_check
    CHECK (modulos_extra <@ ARRAY['MESAS', 'LAVADO', 'SALON', 'GOMERA', 'BOUTIQUE', 'COBROS', 'CELULARES', 'FERRETERIA', 'LAVANDERIA']::text[]);

CREATE TABLE lavanderia_servicios (
    id               UUID PRIMARY KEY,
    empresa_id       UUID NOT NULL REFERENCES empresas(id),
    nombre           VARCHAR(80) NOT NULL,
    unidad           VARCHAR(6) NOT NULL DEFAULT 'PRENDA' CHECK (unidad IN ('PRENDA','LIBRA','KILO')),
    presentacion_id  UUID NOT NULL REFERENCES presentaciones(id),
    dias_entrega     INTEGER NOT NULL DEFAULT 2 CHECK (dias_entrega BETWEEN 0 AND 30),   -- en cuántos días se promete entregarla
    activo           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (empresa_id, nombre)
);

CREATE TABLE lavanderia_ordenes (
    id              UUID PRIMARY KEY,
    sucursal_id     UUID NOT NULL REFERENCES sucursales(id),
    numero          BIGINT NOT NULL,
    estado          VARCHAR(10) NOT NULL DEFAULT 'RECIBIDO' CHECK (estado IN ('RECIBIDO','EN_PROCESO','LISTO','ENTREGADO','CANCELADO')),
    cliente_id      UUID REFERENCES clientes(id),
    cliente_nombre  VARCHAR(80) NOT NULL,
    telefono        VARCHAR(30),
    lineas          JSONB NOT NULL,           -- [{servicioId, servicio, unidad, presentacionId, cantidad}]
    prendas         INTEGER NOT NULL DEFAULT 0 CHECK (prendas >= 0),   -- cuántas piezas se recibieron (para contarlas al entregar)
    prometida_para  DATE NOT NULL,
    notas           TEXT,
    entrada_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
    listo_en        TIMESTAMPTZ,
    entregado_en    TIMESTAMPTZ,
    venta_id        UUID REFERENCES ventas(id),
    creada_por      UUID REFERENCES usuarios(id),
    UNIQUE (sucursal_id, numero)
);
CREATE INDEX ix_lavanderia_ordenes_estado ON lavanderia_ordenes (sucursal_id, estado, entrada_en DESC);

-- Abonos (pago adelantado): el cliente deja un abono al recibir la ropa; al entregar, lo abonado entra a la factura como pago previo
-- (igual que en los apartados) y la caja cobra solo lo que falta.
CREATE TABLE lavanderia_abonos (
    id          UUID PRIMARY KEY,
    orden_id    UUID NOT NULL REFERENCES lavanderia_ordenes(id),
    numero      INTEGER NOT NULL,                  -- consecutivo dentro de la orden (recibo «Abono 1», «Abono 2»…)
    monto       NUMERIC(14,2) NOT NULL CHECK (monto > 0),
    forma_pago  VARCHAR(20) NOT NULL CHECK (forma_pago IN ('EFECTIVO','TARJETA','TRANSFERENCIA','OTRO')),
    referencia  VARCHAR(60),
    usuario_id  UUID REFERENCES usuarios(id),
    creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (orden_id, numero)
);
CREATE TRIGGER tr_lavanderia_abonos_inmutable BEFORE UPDATE OR DELETE ON lavanderia_abonos FOR EACH ROW EXECUTE FUNCTION fn_inmutable();

-- La orden enviada a la caja para cobrarse (una sola vez a la vez), y la venta por cobrar que nace de ella
ALTER TABLE lavanderia_ordenes ADD COLUMN por_cobrar_id UUID;
ALTER TABLE ventas_por_cobrar ADD COLUMN IF NOT EXISTS lavanderia_orden_id UUID REFERENCES lavanderia_ordenes(id);
