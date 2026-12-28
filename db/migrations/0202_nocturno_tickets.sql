-- FactPOS Discoteca: entradas con código QR (preventa, cortesías y lista de invitados) con control de un solo uso en la puerta.
-- Aditivo: la puerta actual (contar personas) no cambia; escanear una entrada registra la misma entrada/salida de disco_ingresos.
CREATE TABLE disco_tickets (
    id               UUID PRIMARY KEY,
    empresa_id       UUID NOT NULL REFERENCES empresas(id),
    sucursal_id      UUID NOT NULL REFERENCES sucursales(id),
    fecha            DATE NOT NULL,                                    -- fecha comercial de la noche en que vale
    codigo           VARCHAR(16) NOT NULL UNIQUE,                      -- lo que lleva el QR
    clase            VARCHAR(10) NOT NULL CHECK (clase IN ('VENTA','CORTESIA','INVITADO')),
    tipo_entrada_id  UUID REFERENCES disco_tipos_entrada(id),
    nombre           VARCHAR(80),
    por_cobrar_id    UUID,                                             -- venta enviada a caja por esta entrada
    estado           VARCHAR(8) NOT NULL DEFAULT 'EMITIDO' CHECK (estado IN ('EMITIDO','ADENTRO','SALIO','ANULADO')),
    primera_entrada_en TIMESTAMPTZ,
    anulado_motivo   VARCHAR(200),
    creado_por       UUID REFERENCES usuarios(id),
    creado_en        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX disco_tickets_dia ON disco_tickets (sucursal_id, fecha);

-- Cada escaneo o cambio queda registrado y no se modifica ni se borra
CREATE TABLE disco_ticket_movs (
    id          UUID PRIMARY KEY,
    ticket_id   UUID NOT NULL REFERENCES disco_tickets(id),
    accion      VARCHAR(10) NOT NULL CHECK (accion IN ('ENTRA','SALE','REINGRESO','ANULA')),
    usuario_id  UUID REFERENCES usuarios(id),
    creado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX disco_ticket_movs_ticket ON disco_ticket_movs (ticket_id);
CREATE TRIGGER tr_disco_ticket_movs_inmutable BEFORE UPDATE OR DELETE ON disco_ticket_movs FOR EACH ROW EXECUTE FUNCTION fn_inmutable();
