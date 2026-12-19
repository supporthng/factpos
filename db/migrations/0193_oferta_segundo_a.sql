-- Nuevo tipo de oferta: SEGUNDO_A («el segundo a 50 %»). valor = % de descuento que lleva la segunda pieza de cada pareja.
-- Las parejas se arman con todas las piezas que cubre la oferta (por modelo de ropa o por categoría), de la más cara a la más barata.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
            WHERE conrelid = 'ofertas'::regclass AND contype = 'c'
              AND pg_get_constraintdef(oid) LIKE '%ARRAY%' AND pg_get_constraintdef(oid) LIKE '%LLEVA_PAGA%' AND pg_get_constraintdef(oid) LIKE '%tipo%'
  LOOP
    EXECUTE format('ALTER TABLE ofertas DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE ofertas ADD CONSTRAINT ofertas_tipo_check
  CHECK (tipo IN ('PORCENTAJE', 'PRECIO_ESPECIAL', 'LLEVA_PAGA', 'POR_VOLUMEN', 'PAQUETE', 'SEGUNDO_A'));
ALTER TABLE ofertas ADD CONSTRAINT ofertas_segundo_a_check
  CHECK (tipo <> 'SEGUNDO_A' OR (valor > 0 AND valor <= 100));
