import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pool, ErrorNegocio } from "../db.js";

const uuid = z.string().uuid();
const empresaDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-empresa-id"]);

/**
 * Proveedores: lista con lo comprado en el año, ficha con sus últimas compras y edición de sus datos.
 * Crear un proveedor sigue en POST /central/proveedores (rutas/central-productos.ts), que usa Compras.
 */
export async function rutasCentralProveedores(app: FastifyInstance) {
  app.get("/central/proveedores", async (req) => {
    const f = z.object({ q: z.string().trim().max(60).optional(), inactivos: z.string().optional() }).parse(req.query);
    const r = await pool.query(
      `SELECT p.id, p.nombre, p.rnc, p.telefono, p.activo,
              MAX(c.fecha_factura) AS "ultimaCompra",
              COALESCE(SUM(c.total) FILTER (WHERE c.fecha_factura >= date_trunc('year', now())::date), 0)::text AS "totalAnio"
         FROM proveedores p LEFT JOIN compras c ON c.proveedor_id = p.id
        WHERE p.empresa_id = $1 AND ($2::boolean OR p.activo)
          AND ($3::text IS NULL OR p.nombre ILIKE '%' || $3 || '%' OR p.rnc LIKE $3 || '%' OR p.telefono LIKE '%' || $3 || '%')
        GROUP BY p.id ORDER BY p.nombre LIMIT 500`,
      [empresaDe(req), f.inactivos === "1", f.q || null]);
    return r.rows;
  });

  app.get("/central/proveedores/:id", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const e = empresaDe(req);
    const p = (await pool.query(`SELECT id, nombre, rnc, telefono, activo FROM proveedores WHERE id = $1 AND empresa_id = $2`, [id, e])).rows[0];
    if (!p) throw new ErrorNegocio("Proveedor no encontrado", 404);
    const compras = (await pool.query(
      `SELECT id, fecha_factura AS fecha, total::text AS total, condicion, ncf_proveedor AS ncf FROM compras WHERE proveedor_id = $1 ORDER BY fecha_factura DESC, creado_en DESC LIMIT 10`, [id])).rows;
    const anio = (await pool.query<{ t: string }>(
      `SELECT COALESCE(SUM(total), 0)::text AS t FROM compras WHERE proveedor_id = $1 AND fecha_factura >= date_trunc('year', now())::date`, [id])).rows[0].t;
    return { ...p, compras, totalAnio: anio };
  });

  app.patch("/central/proveedores/:id", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const b = z.object({
      nombre: z.string().trim().min(2).max(80),
      rnc: z.string().regex(/^\d{9}(\d{2})?$/, "RNC de 9 u 11 dígitos").nullable().default(null),
      telefono: z.string().trim().max(20).nullable().default(null),
      activo: z.boolean().default(true),
    }).parse(req.body);
    const r = await pool.query(
      `UPDATE proveedores SET nombre = $3, rnc = $4, telefono = $5, activo = $6, version = version + 1, actualizado_en = now() WHERE id = $1 AND empresa_id = $2`,
      [id, empresaDe(req), b.nombre, b.rnc, b.telefono || null, b.activo]);
    if (!r.rowCount) throw new ErrorNegocio("Proveedor no encontrado", 404);
    return { ok: true };
  });
}
