import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Decimal } from "decimal.js";
import { uuidv7 } from "@factpos/compartido";
import { pool, enTransaccion, ErrorNegocio } from "../db.js";
import { consumirMaterial, ordenAbierta } from "./central-autopaint-materiales.js";

const uuid = z.string().uuid();
const empresaDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-empresa-id"]);

/**
 * AutoPaint · fórmulas de color: cada color lleva su mezcla base (por defecto 1,000 ml) con los productos del inventario que la componen.
 * Preparar una mezcla para una orden gasta cada componente en proporción a los mililitros que se preparan, todo o nada.
 */
export const cantidadPreparada = (porBase: Decimal.Value, baseMl: Decimal.Value, ml: Decimal.Value) =>
  new Decimal(porBase).times(ml).div(baseMl).toDecimalPlaces(3);

export async function rutasCentralAutopaintFormulas(app: FastifyInstance) {
  app.get("/central/autopaint/formulas", async (req) => {
    const r = await pool.query(
      `SELECT f.id, f.codigo, f.nombre, f.base_ml::text AS "baseMl", f.activa,
              COALESCE(json_agg(json_build_object('productoId', c.producto_id, 'producto', p.nombre, 'sku', p.sku, 'unidad', p.unidad_base, 'cantidad', c.cantidad::text) ORDER BY c.orden)
                       FILTER (WHERE c.id IS NOT NULL), '[]') AS componentes
         FROM ap_formulas f LEFT JOIN ap_formula_componentes c ON c.formula_id = f.id LEFT JOIN productos p ON p.id = c.producto_id
        WHERE f.empresa_id = $1 GROUP BY f.id ORDER BY f.activa DESC, f.nombre LIMIT 500`, [empresaDe(req)]);
    return r.rows;
  });

  app.post("/central/autopaint/formulas", async (req, rep) => {
    const b = z.object({
      codigo: z.string().trim().min(1).max(30), nombre: z.string().trim().min(2).max(80), baseMl: z.number().positive().max(100000).default(1000),
      componentes: z.array(z.object({ productoId: uuid, cantidad: z.number().positive().max(1_000_000) })).min(1, "Agregue al menos un componente").max(20),
    }).parse(req.body);
    const e = empresaDe(req);
    const id = uuidv7();
    await enTransaccion(async (c) => {
      for (const x of b.componentes) if (!(await c.query("SELECT 1 FROM productos WHERE id = $1 AND empresa_id = $2", [x.productoId, e])).rowCount) throw new ErrorNegocio("Producto no encontrado", 404);
      try { await c.query("INSERT INTO ap_formulas (id, empresa_id, codigo, nombre, base_ml) VALUES ($1,$2,$3,$4,$5)", [id, e, b.codigo, b.nombre, b.baseMl]); }
      catch (er) { if ((er as { code?: string }).code === "23505") throw new ErrorNegocio("Ya hay una fórmula con ese código", 409); throw er; }
      let orden = 1;
      for (const x of b.componentes) await c.query("INSERT INTO ap_formula_componentes (id, formula_id, producto_id, cantidad, orden) VALUES ($1,$2,$3,$4,$5)", [uuidv7(), id, x.productoId, x.cantidad, orden++]);
    });
    rep.code(201);
    return { id };
  });

  app.patch("/central/autopaint/formulas/:id", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const b = z.object({ activa: z.boolean() }).parse(req.body);
    const r = await pool.query("UPDATE ap_formulas SET activa = $3 WHERE id = $1 AND empresa_id = $2", [id, empresaDe(req), b.activa]);
    if (!r.rowCount) throw new ErrorNegocio("Fórmula no encontrada", 404);
    return { ok: true };
  });

  /** Preparar «ml» de una fórmula para una orden: cada componente sale del inventario en proporción; si falta existencia de alguno, no sale nada. */
  app.post("/central/autopaint/ordenes/:id/formula", async (req, rep) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const b = z.object({ formulaId: uuid, ml: z.number().positive().max(100000), sucursalId: uuid }).parse(req.body);
    const e = empresaDe(req);
    const usuario = uuid.parse(req.headers["x-usuario-id"]);
    await enTransaccion(async (c) => {
      const o = await ordenAbierta(c, id, e);
      const f = (await c.query<{ codigo: string; nombre: string; base_ml: string; activa: boolean }>("SELECT codigo, nombre, base_ml::text, activa FROM ap_formulas WHERE id = $1 AND empresa_id = $2", [b.formulaId, e])).rows[0];
      if (!f) throw new ErrorNegocio("Fórmula no encontrada", 404);
      if (!f.activa) throw new ErrorNegocio("Esa fórmula está desactivada", 409);
      const comp = (await c.query<{ producto_id: string; cantidad: string }>("SELECT producto_id, cantidad::text FROM ap_formula_componentes WHERE formula_id = $1 ORDER BY orden", [b.formulaId])).rows;
      for (const x of comp) {
        const q = cantidadPreparada(x.cantidad, f.base_ml, b.ml);
        if (q.lte(0)) continue;
        await consumirMaterial(c, { ordenId: id, numero: o.numero, empresaId: e, usuario, sucursalId: b.sucursalId, productoId: x.producto_id, cantidad: q, nota: `Fórmula ${f.codigo} · ${f.nombre} · ${b.ml} ml` });
      }
    });
    rep.code(201);
    return { ok: true };
  });
}
