-- Barra y cocina: pasos opcionales aceptar → preparando → listo → despachada y aviso de faltante, con quién y a qué hora.
-- Aditivo: el estado PENDIENTE/LISTA de siempre no cambia; solo se agregan marcas de tiempo. Quien no use los botones nuevos no nota nada.
ALTER TABLE comandas ADD COLUMN IF NOT EXISTS aceptada_en    TIMESTAMPTZ;
ALTER TABLE comandas ADD COLUMN IF NOT EXISTS aceptada_por   UUID REFERENCES usuarios(id);
ALTER TABLE comandas ADD COLUMN IF NOT EXISTS despachada_en  TIMESTAMPTZ;
ALTER TABLE comandas ADD COLUMN IF NOT EXISTS despachada_por UUID REFERENCES usuarios(id);
ALTER TABLE comandas ADD COLUMN IF NOT EXISTS faltante_en    TIMESTAMPTZ;
ALTER TABLE comandas ADD COLUMN IF NOT EXISTS faltante_nota  VARCHAR(200);

-- Corrección: la columna estado era VARCHAR(8) pero su valor inicial «PENDIENTE» tiene 9 letras, y al enviar una comanda a la barra el
-- servidor fallaba con «value too long for type character varying(8)». Se ensancha (solo si hace falta; nunca se achica).
DO $$
BEGIN
  IF (SELECT character_maximum_length FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'comandas' AND column_name = 'estado') < 10 THEN
    ALTER TABLE comandas ALTER COLUMN estado TYPE VARCHAR(10);
  END IF;
END $$;
