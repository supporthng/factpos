-- 0191 · Caja v2: de dónde viene cada venta enviada a cobrar (el nombre lo pone quien la envía: Vendedor, AutoPaint,
-- Taller...) y su referencia (orden y placa, por ejemplo). Columnas opcionales: lo ya enviado sigue igual y se muestra
-- como «Vendedor». No hay una lista fija de tipos de negocio: cada tipo envía con su propio nombre.
ALTER TABLE ventas_por_cobrar
    ADD COLUMN IF NOT EXISTS origen     TEXT CHECK (char_length(origen) BETWEEN 1 AND 30),
    ADD COLUMN IF NOT EXISTS referencia TEXT CHECK (char_length(referencia) <= 80);
