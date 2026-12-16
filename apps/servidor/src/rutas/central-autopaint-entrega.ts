import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Decimal } from "decimal.js";
import { uuidv7 } from "@factpos/compartido";
import { pool, enTransaccion, ErrorNegocio } from "../db.js";

const uuid = z.string().uuid();
const empresaDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-empresa-id"]);

/**
 * AutoPaint · entrega del vehículo: control de calidad, garantía y cobro con una factura normal (la misma pantalla de factura de todo el sistema,
 * con su comprobante fiscal). La orden pasa a ENTREGADA solo cuando está LISTA, con todos los puntos de calidad revisados y su factura emitida.
 */
export const PUNTOS_CALIDAD = ["pintura", "brillo", "piezas", "luces", "limpieza"] as const;
export const calidadCompleta = (c: unknown): boolean => !!c && typeof c === "object" && PUNTOS_CALIDAD.every((k) => (c as Record<string, unknown>)[k] === true);

export async function rutasCentralAutopaintEntrega(app: FastifyInstance) {
  app.get("/central/autopaint/ordenes/:id/entrega", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const o = (await pool.query(
      `SELECT o.id, o.numero::text AS numero, o.etapa, o.trabajo, o.control_calidad AS calidad, o.garantia, o.venta_id AS "ventaId",
              v.placa, v.marca, v.modelo, v.anio, v.propietario, v.documento,
              c.itbis_pct::text AS "itbisPct", c.anticipo_pct::text AS "anticipoPct", c.subtotal::text AS subtotal, c.itbis::text AS itbis, c.total::text AS total, c.numero::text AS "cotizacion"
         FROM ap_ordenes o JOIN ap_vehiculos v ON v.id = o.vehiculo_id LEFT JOIN ap_cotizaciones c ON c.id = o.cotizacion_id
        WHERE o.id = $1 AND o.empresa_id = $2`, [id, empresaDe(req)])).rows[0];
    if (!o) throw new ErrorNegocio("Orden no encontrada", 404);
    const items = o.cotizacion
      ? (await pool.query(`SELECT i.servicio, i.pieza, i.tipo, i.importe::text AS importe FROM ap_cotizacion_items i JOIN ap_ordenes x ON x.cotizacion_id = i.cotizacion_id WHERE x.id = $1 ORDER BY i.orden`, [id])).rows
      : [];
    const anticipo = o.total ? new Decimal(o.total).times(o.anticipoPct).div(100).toDecimalPlaces(2).toFixed(2) : null;
    return { ...o, items, anticipo, puntos: PUNTOS_CALIDAD, lista: o.etapa === "LISTO" && calidadCompleta(o.calidad) };
  });

  /** Guardar el control de calidad y la garantía (solo mientras la orden está lista para entregar). */
  app.put("/central/autopaint/ordenes/:id/entrega", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const b = z.object({
      calidad: z.object(Object.fromEntries(PUNTOS_CALIDAD.map((k) => [k, z.boolean()])) as Record<(typeof PUNTOS_CALIDAD)[number], z.ZodBoolean>),
      garantia: z.string().trim().max(120).nullable().default(null),
    }).parse(req.body);
    const r = await pool.query("UPDATE ap_ordenes SET control_calidad = $3, garantia = $4 WHERE id = $1 AND empresa_id = $2 AND etapa = 'LISTO'", [id, empresaDe(req), JSON.stringify(b.calidad), b.garantia || null]);
    if (!r.rowCount) throw new ErrorNegocio("Solo se revisa una orden que está lista para entregar", 409);
    return { ok: true };
  });

  /** La orden se facturó (desde la pantalla de factura): queda ENTREGADA y enlazada a su factura. */
  app.post("/central/autopaint/ordenes/:id/factura", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const { ventaId } = z.object({ ventaId: uuid }).parse(req.body);
    const e = empresaDe(req);
    const usuario = z.string().uuid().safeParse(req.headers["x-usuario-id"]).data ?? null;
    await enTransaccion(async (c) => {
      const o = (await c.query<{ etapa: string; control_calidad: unknown; venta_id: string | null }>("SELECT etapa, control_calidad, venta_id FROM ap_ordenes WHERE id = $1 AND empresa_id = $2 FOR UPDATE", [id, e])).rows[0];
      if (!o) throw new ErrorNegocio("Orden no encontrada", 404);
      if (o.etapa !== "LISTO") throw new ErrorNegocio("Solo se cobra y entrega una orden que ya está lista", 409);
      if (!calidadCompleta(o.control_calidad)) throw new ErrorNegocio("Falta completar el control de calidad antes de entregar", 409);
      if (!(await c.query("SELECT 1 FROM ventas v JOIN sucursales s ON s.id = v.sucursal_id WHERE v.id = $1 AND s.empresa_id = $2", [ventaId, e])).rowCount) throw new ErrorNegocio("Factura no encontrada", 404);
      await c.query("UPDATE ap_ordenes SET etapa = 'ENTREGADO', entregada_en = now(), venta_id = $2 WHERE id = $1", [id, ventaId]);
      await c.query("UPDATE ap_orden_etapas SET salio_en = now() WHERE orden_id = $1 AND salio_en IS NULL", [id]);
      await c.query("INSERT INTO ap_orden_etapas (id, orden_id, etapa, usuario_id) VALUES ($1,$2,'ENTREGADO',$3)", [uuidv7(), id, usuario]);
    });
    return { ok: true };
  });
}
