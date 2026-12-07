-- =====================================================================
-- 0181 · Rol «Encargado» listo para usar
--   Encargado de tienda: crea y edita productos, maneja precios y compras, ajusta inventario, busca, modifica y anula facturas,
--   y ve reportes y cierres de caja.
--   Para que vea todas las sucursales, el usuario se crea sin sucursales marcadas (vacío = todas).
--   No maneja usuarios, configuración ni facturación electrónica; otros permisos se le pueden marcar en «Usuarios y roles».
-- =====================================================================
INSERT INTO roles (id, empresa_id, nombre, permisos)
SELECT gen_random_uuid(), e.id, 'Encargado',
       ARRAY['admin.productos', 'admin.precios', 'admin.compras', 'admin.inventario', 'admin.facturas', 'venta.anular', 'admin.reportes', 'admin.cierres']
  FROM empresas e
 WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.empresa_id = e.id AND lower(r.nombre) = 'encargado');
