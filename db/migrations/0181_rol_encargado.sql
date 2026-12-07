-- =====================================================================
-- 0181 · Rol «Encargado» listo para usar
--   Encargado de tienda: crea y edita productos, ajusta inventario, y busca, modifica y anula facturas.
--   Para que vea todas las sucursales, el usuario se crea sin sucursales marcadas (vacío = todas).
--   No ve compras, precios, reportes, cierres ni usuarios; esos permisos se le pueden marcar en «Usuarios y roles».
-- =====================================================================
INSERT INTO roles (id, empresa_id, nombre, permisos)
SELECT gen_random_uuid(), e.id, 'Encargado',
       ARRAY['admin.productos', 'admin.inventario', 'admin.facturas', 'venta.anular']
  FROM empresas e
 WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.empresa_id = e.id AND lower(r.nombre) = 'encargado');
