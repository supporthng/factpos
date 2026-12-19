import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pool } from "../db.js";

const uuid = z.string().uuid();
const empresaDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-empresa-id"]);

/** AutoPaint · inicio: el taller de un vistazo (vehículos en el taller, listos, atrasados, lo facturado del mes y las órdenes por etapa). */
export async function rutasCentralAutopaintInicio(app: FastifyInstance) {
  app.get("/central/autopaint/resumen", async (req) => {
    const e = empresaDe(req);
    const hoyRD = "(now() AT TIME ZONE 'America/Santo_Domingo')::date";
    const k = (await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE etapa <> 'ENTREGADO')::int AS "enTaller",
         COUNT(*) FILTER (WHERE etapa = 'LISTO')::int AS listos,
         COUNT(*) FILTER (WHERE etapa NOT IN ('LISTO','ENTREGADO') AND fecha_prometida < ${hoyRD})::int AS atrasados,
         COALESCE(SUM(total) FILTER (WHERE etapa = 'LISTO'), 0)::text AS "porCobrar",
         COUNT(*) FILTER (WHERE etapa = 'LISTO' AND venta_id IS NULL)::int AS "listosSinFactura"
       FROM ap_ordenes WHERE empresa_id = $1`, [e])).rows[0];
    const entran = (await pool.query(`SELECT COUNT(*)::int AS n FROM ap_recepciones WHERE empresa_id = $1 AND estado = 'RECIBIDA' AND (creado_en AT TIME ZONE 'America/Santo_Domingo')::date = ${hoyRD}`, [e])).rows[0].n;
    const ingresos = (await pool.query(
      `SELECT COALESCE(SUM(COALESCE(c.subtotal, o.total)), 0)::text AS t, COUNT(*)::int AS n
         FROM ap_ordenes o LEFT JOIN ap_cotizaciones c ON c.id = o.cotizacion_id
        WHERE o.empresa_id = $1 AND o.etapa = 'ENTREGADO' AND date_trunc('month', o.entregada_en AT TIME ZONE 'America/Santo_Domingo') = date_trunc('month', now() AT TIME ZONE 'America/Santo_Domingo')`, [e])).rows[0];
    const etapas = (await pool.query(`SELECT etapa, COUNT(*)::int AS n FROM ap_ordenes WHERE empresa_id = $1 AND etapa <> 'ENTREGADO' GROUP BY etapa`, [e])).rows;
    const alertas = (await pool.query(
      `SELECT o.id, o.numero::text AS numero, v.placa, v.marca, v.modelo, to_char(o.fecha_prometida,'YYYY-MM-DD') AS "fechaPrometida",
              (${hoyRD} - o.fecha_prometida)::int AS "diasAtraso"
         FROM ap_ordenes o JOIN ap_vehiculos v ON v.id = o.vehiculo_id
        WHERE o.empresa_id = $1 AND o.etapa NOT IN ('LISTO','ENTREGADO') AND o.fecha_prometida <= ${hoyRD}
        ORDER BY o.fecha_prometida LIMIT 20`, [e])).rows;
    return { ...k, entranHoy: entran, ingresosMes: ingresos.t, entregadasMes: ingresos.n, etapas, alertas };
  });
}
