-- Discoteca: forma «mueble» (sofá o área VIP) en el plano del salón y reservas enlazadas a una mesa del plano.
-- Aditivo: las mesas existentes no cambian; mesa_id es opcional (sin clave foránea: la reserva puede crearse en otro servidor que no tenga el plano).
ALTER TABLE mesas DROP CONSTRAINT IF EXISTS mesas_forma_check;
ALTER TABLE mesas ADD CONSTRAINT mesas_forma_check CHECK (forma IN ('CUADRADA','REDONDA','LARGA','MUEBLE'));
ALTER TABLE disco_reservas ADD COLUMN IF NOT EXISTS mesa_id UUID;
CREATE INDEX IF NOT EXISTS disco_reservas_mesa ON disco_reservas (mesa_id) WHERE mesa_id IS NOT NULL;
