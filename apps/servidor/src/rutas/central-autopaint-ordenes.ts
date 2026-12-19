import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Decimal } from "decimal.js";
import type pg from "pg";
import { uuidv7 } from "@factpos/compartido";
import { pool, enTransaccion, ErrorNegocio } from "../db.js";

const uuid = z.string().uuid();
const empresaDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-empresa-id"]);
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * AutoPaint · cotización por piezas y servicios, y órdenes de trabajo por etapas (tablero de producción).
 * Aprobar una cotización crea la orden sin volver a digitar nada. Escribir pide el permiso «admin.autopaint».
 */
export const ETAPAS = ["PENDIENTE", "DESABOLLADURA", "PREPARACION", "PINTURA", "TERMINACION", "LISTO", "ENTREGADO"] as const;
export const TIPOS_ITEM = ["PINTURA", "DESABOLLADURA", "MANO_OBRA", "REPUESTO", "PULIDO"] as const;
export const PRIORIDADES = ["ALTA", "MEDIA", "BAJA"] as const;

/** Subtotal, ITBIS y total de las líneas (a dos decimales, redondeando el ITBIS). */
export function totalesCotizacion(importes: number[], itbisPct: number) {
  const subtotal = importes.reduce((s, x) => s.plus(x), new Decimal(0));
  const itbis = subtotal.times(itbisPct).div(100).toDecimalPlaces(2);
  return { subtotal: subtotal.toFixed(2), itbis: itbis.toFixed(2), total: subtotal.plus(itbis).toFixed(2) };
}

async function siguienteNumero(c: pg.PoolClient, tabla: "ap_cotizaciones" | "ap_ordenes", empresaId: string): Promise<string> {
  await c.query("SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2))", [tabla, empresaId]);
  return (await c.query<{ n: string }>(`SELECT (COALESCE(MAX(numero), 0) + 1)::text AS n FROM ${tabla} WHERE empresa_id = $1`, [empresaId])).rows[0]!.n;
}

const itemSchema = z.object({
  servicio: z.string().trim().min(2).max(80),
  pieza: z.string().trim().max(60).nullable().default(null),
  tipo: z.enum(TIPOS_ITEM).default("PINTURA"),
  importe: z.number().min(0).max(100_000_000),
});

export async function rutasCentralAutopaintOrdenes(app: FastifyInstance) {
  app.get("/central/autopaint/cotizaciones", async (req) => {
    const r = await pool.query(
      `SELECT c.id, c.numero::text AS numero, c.estado, c.creado_en AS fecha, c.total::text AS total, v.placa, v.marca, v.modelo, v.anio
         FROM ap_cotizaciones c JOIN ap_vehiculos v ON v.id = c.vehiculo_id WHERE c.empresa_id = $1 ORDER BY c.creado_en DESC LIMIT 300`, [empresaDe(req)]);
    return r.rows;
  });

  app.get("/central/autopaint/cotizaciones/:id", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const c = (await pool.query(
      `SELECT c.id, c.numero::text AS numero, c.estado, c.creado_en AS fecha, to_char(c.valida_hasta,'YYYY-MM-DD') AS "validaHasta",
              c.itbis_pct::text AS "itbisPct", c.anticipo_pct::text AS "anticipoPct", c.subtotal::text AS subtotal, c.itbis::text AS itbis, c.total::text AS total,
              c.vehiculo_id AS "vehiculoId", c.recepcion_id AS "recepcionId", v.placa, v.marca, v.modelo, v.anio, v.color, v.propietario,
              (SELECT o.id FROM ap_ordenes o WHERE o.cotizacion_id = c.id LIMIT 1) AS "ordenId"
         FROM ap_cotizaciones c JOIN ap_vehiculos v ON v.id = c.vehiculo_id WHERE c.id = $1 AND c.empresa_id = $2`, [id, empresaDe(req)])).rows[0];
    if (!c) throw new ErrorNegocio("Cotización no encontrada", 404);
    const items = (await pool.query(`SELECT id, servicio, pieza, tipo, importe::text AS importe FROM ap_cotizacion_items WHERE cotizacion_id = $1 ORDER BY orden`, [id])).rows;
    return { ...c, anticipo: new Decimal(c.total).times(c.anticipoPct).div(100).toDecimalPlaces(2).toFixed(2), items };
  });

  /** Nueva cotización de un vehículo (de una recepción, si viene de ella). Los totales los calcula el servidor. */
  app.post("/central/autopaint/cotizaciones", async (req, rep) => {
    const b = z.object({
      vehiculoId: uuid, recepcionId: uuid.nullable().default(null), validaHasta: fecha.nullable().default(null),
      itbisPct: z.number().min(0).max(100).default(18), anticipoPct: z.number().min(0).max(100).default(40),
      items: z.array(itemSchema).min(1, "Agregue al menos una pieza o servicio").max(60),
    }).parse(req.body);
    const e = empresaDe(req);
    const usuario = z.string().uuid().safeParse(req.headers["x-usuario-id"]).data ?? null;
    const t = totalesCotizacion(b.items.map((i) => i.importe), b.itbisPct);
    const out = await enTransaccion(async (c) => {
      const v = (await c.query("SELECT 1 FROM ap_vehiculos WHERE id = $1 AND empresa_id = $2", [b.vehiculoId, e])).rows[0];
      if (!v) throw new ErrorNegocio("Vehículo no encontrado", 404);
      const numero = await siguienteNumero(c, "ap_cotizaciones", e);
      const id = uuidv7();
      await c.query(
        `INSERT INTO ap_cotizaciones (id, empresa_id, numero, vehiculo_id, recepcion_id, valida_hasta, itbis_pct, anticipo_pct, subtotal, itbis, total, usuario_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [id, e, numero, b.vehiculoId, b.recepcionId, b.validaHasta, b.itbisPct, b.anticipoPct, t.subtotal, t.itbis, t.total, usuario]);
      let orden = 1;
      for (const i of b.items) {
        await c.query("INSERT INTO ap_cotizacion_items (id, cotizacion_id, servicio, pieza, tipo, importe, orden) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [uuidv7(), id, i.servicio, i.pieza || null, i.tipo, i.importe.toFixed(2), orden++]);
      }
      return { id, numero, ...t };
    });
    rep.code(201);
    return out;
  });

  /** Aprobar: la cotización pasa a APROBADA y se crea la orden de trabajo (pendiente) con la fecha prometida de la recepción. Una sola vez. */
  app.post("/central/autopaint/cotizaciones/:id/aprobar", async (req, rep) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const b = z.object({ prioridad: z.enum(PRIORIDADES).default("MEDIA"), fechaPrometida: fecha.nullable().default(null), responsable: z.string().trim().max(80).nullable().default(null) }).parse(req.body ?? {});
    const e = empresaDe(req);
    const usuario = z.string().uuid().safeParse(req.headers["x-usuario-id"]).data ?? null;
    const out = await enTransaccion(async (c) => {
      const q = (await c.query<{ estado: string; vehiculo_id: string; recepcion_id: string | null; total: string; prometida: string | null }>(
        `SELECT c.estado, c.vehiculo_id, c.recepcion_id, c.total::text, to_char(r.fecha_prometida,'YYYY-MM-DD') AS prometida
           FROM ap_cotizaciones c LEFT JOIN ap_recepciones r ON r.id = c.recepcion_id WHERE c.id = $1 AND c.empresa_id = $2 FOR UPDATE OF c`, [id, e])).rows[0];
      if (!q) throw new ErrorNegocio("Cotización no encontrada", 404);
      if (q.estado !== "BORRADOR") throw new ErrorNegocio("Esta cotización ya fue respondida", 409);
      const trabajo = (await c.query<{ servicio: string }>("SELECT servicio FROM ap_cotizacion_items WHERE cotizacion_id = $1 ORDER BY orden", [id])).rows.map((x) => x.servicio).join(", ");
      const numero = await siguienteNumero(c, "ap_ordenes", e);
      const oid = uuidv7();
      await c.query(
        `INSERT INTO ap_ordenes (id, empresa_id, numero, vehiculo_id, recepcion_id, cotizacion_id, prioridad, responsable, trabajo, fecha_prometida, total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [oid, e, numero, q.vehiculo_id, q.recepcion_id, id, b.prioridad, b.responsable, trabajo, b.fechaPrometida ?? q.prometida, q.total]);
      await c.query("INSERT INTO ap_orden_etapas (id, orden_id, etapa, responsable, usuario_id) VALUES ($1,$2,'PENDIENTE',$3,$4)", [uuidv7(), oid, b.responsable, usuario]);
      await c.query("UPDATE ap_cotizaciones SET estado = 'APROBADA' WHERE id = $1", [id]);
      return { ordenId: oid, numero };
    });
    rep.code(201);
    return out;
  });

  app.post("/central/autopaint/cotizaciones/:id/rechazar", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const r = await pool.query("UPDATE ap_cotizaciones SET estado = 'RECHAZADA' WHERE id = $1 AND empresa_id = $2 AND estado = 'BORRADOR'", [id, empresaDe(req)]);
    if (!r.rowCount) throw new ErrorNegocio("Solo se rechaza una cotización sin responder", 409);
    return { ok: true };
  });

  /** Tablero de producción: las órdenes abiertas (con las entregadas de los últimos 7 días fuera). «atrasadas» = pasó la fecha prometida y no está lista. */
  app.get("/central/autopaint/ordenes", async (req) => {
    const f = z.object({ responsable: z.string().trim().max(80).optional(), atrasadas: z.string().optional() }).parse(req.query);
    const r = await pool.query(
      `SELECT o.id, o.numero::text AS numero, o.etapa, o.prioridad, o.responsable, o.trabajo, to_char(o.fecha_prometida,'YYYY-MM-DD') AS "fechaPrometida",
              o.total::text AS total, v.placa, v.marca, v.modelo,
              (o.fecha_prometida IS NOT NULL AND o.fecha_prometida < (now() AT TIME ZONE 'America/Santo_Domingo')::date AND o.etapa NOT IN ('LISTO','ENTREGADO')) AS atrasada
         FROM ap_ordenes o JOIN ap_vehiculos v ON v.id = o.vehiculo_id
        WHERE o.empresa_id = $1 AND o.etapa <> 'ENTREGADO'
          AND ($2::text IS NULL OR o.responsable = $2)
          AND (NOT $3::boolean OR (o.fecha_prometida < (now() AT TIME ZONE 'America/Santo_Domingo')::date AND o.etapa <> 'LISTO'))
        ORDER BY CASE o.prioridad WHEN 'ALTA' THEN 1 WHEN 'MEDIA' THEN 2 ELSE 3 END, o.fecha_prometida NULLS LAST, o.creado_en LIMIT 500`,
      [empresaDe(req), f.responsable ?? null, f.atrasadas === "1"]);
    return { etapas: ETAPAS.filter((x) => x !== "ENTREGADO"), ordenes: r.rows };
  });

  app.get("/central/autopaint/ordenes/:id", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const o = (await pool.query(
      `SELECT o.id, o.numero::text AS numero, o.etapa, o.prioridad, o.responsable, o.trabajo, to_char(o.fecha_prometida,'YYYY-MM-DD') AS "fechaPrometida", o.total::text AS total,
              o.creado_en AS fecha, o.cotizacion_id AS "cotizacionId", v.placa, v.marca, v.modelo, v.anio, v.color, v.propietario
         FROM ap_ordenes o JOIN ap_vehiculos v ON v.id = o.vehiculo_id WHERE o.id = $1 AND o.empresa_id = $2`, [id, empresaDe(req)])).rows[0];
    if (!o) throw new ErrorNegocio("Orden no encontrada", 404);
    const etapas = (await pool.query(`SELECT etapa, responsable, entro_en AS "entroEn", salio_en AS "salioEn" FROM ap_orden_etapas WHERE orden_id = $1 ORDER BY entro_en`, [id])).rows;
    return { ...o, etapas };
  });

  /** Mover la orden de etapa (hacia adelante o atrás, para corregir) y/o cambiar responsable y prioridad. «Entregado» no se marca aquí: lo hace la entrega con su factura. */
  app.patch("/central/autopaint/ordenes/:id", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const b = z.object({
      etapa: z.enum(ETAPAS).optional(), responsable: z.string().trim().max(80).nullable().optional(), prioridad: z.enum(PRIORIDADES).optional(), fechaPrometida: fecha.nullable().optional(),
    }).parse(req.body);
    if (b.etapa === "ENTREGADO") throw new ErrorNegocio("La entrega se registra al cobrar y entregar el vehículo", 400);
    const e = empresaDe(req);
    const usuario = z.string().uuid().safeParse(req.headers["x-usuario-id"]).data ?? null;
    await enTransaccion(async (c) => {
      const o = (await c.query<{ etapa: string; responsable: string | null }>("SELECT etapa, responsable FROM ap_ordenes WHERE id = $1 AND empresa_id = $2 FOR UPDATE", [id, e])).rows[0];
      if (!o) throw new ErrorNegocio("Orden no encontrada", 404);
      if (o.etapa === "ENTREGADO") throw new ErrorNegocio("La orden ya fue entregada", 409);
      const responsable = b.responsable === undefined ? o.responsable : b.responsable || null;
      await c.query(
        `UPDATE ap_ordenes SET etapa = COALESCE($3, etapa), responsable = $4, prioridad = COALESCE($5, prioridad),
                fecha_prometida = CASE WHEN $6::boolean THEN $7::date ELSE fecha_prometida END WHERE id = $1 AND empresa_id = $2`,
        [id, e, b.etapa ?? null, responsable, b.prioridad ?? null, b.fechaPrometida !== undefined, b.fechaPrometida ?? null]);
      if (b.etapa && b.etapa !== o.etapa) {
        await c.query("UPDATE ap_orden_etapas SET salio_en = now() WHERE orden_id = $1 AND salio_en IS NULL", [id]);
        await c.query("INSERT INTO ap_orden_etapas (id, orden_id, etapa, responsable, usuario_id) VALUES ($1,$2,$3,$4,$5)", [uuidv7(), id, b.etapa, responsable, usuario]);
      }
    });
    return { ok: true };
  });
}
