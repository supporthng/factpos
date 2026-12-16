-- 0191 · Caja v2: de dónde viene cada venta enviada a cobrar (vendedor, taller, AutoPaint, delivery) y su referencia
-- (orden y placa, por ejemplo). Columnas opcionales: lo ya enviado sigue igual y se muestra como «Vendedor».
ALTER TABLE ventas_por_cobrar
    ADD COLUMN IF NOT EXISTS origen     TEXT CHECK (origen IN ('VENDEDOR','TALLER','AUTOPAINT','DELIVERY')),
    ADD COLUMN IF NOT EXISTS referencia TEXT CHECK (char_length(referencia) <= 80);
