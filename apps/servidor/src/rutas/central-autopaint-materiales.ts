import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Decimal } from "decimal.js";
import type { PoolClient } from "pg";
import { uuidv7 } from "@factpos/compartido";
import { pool, enTransaccion, ErrorNegocio } from "../db.js";
import { almacenDe, crearAjuste } from "./central-inventario.js";

const uuid = z.string().uuid();
const empresaDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-empresa-id"]);

/**
 * AutoPaint · materiales gastados por orden y rentabilidad por vehículo.
 * Un material registrado sale del inventario como consumo interno (el mismo ajuste que usan Lavado y Salón) al costo vigente, y ese costo
 * queda guardado en la línea. La rentabilidad compara lo cobrado sin ITBIS con materiales + mano de obra + repuestos + otros costos.
 */
export function rentabilidad(ingreso: Decimal.Value, materiales: Decimal.Value, manoObra: Decimal.Value, repuestos: Decimal.Value, otros: Decimal.Value) {
  const costo = new Decimal(materiales).plus(manoObra).plus(repuestos).plus(otros);
  const beneficio = new Decimal(ingreso).minus(costo);
  const margen = new Decimal(ingreso).gt(0) ? beneficio.div(ingreso).times(100).toDecimalPlaces(2) : new Decimal(0);
  return { costo: costo.toFixed(2), beneficio: beneficio.toFixed(2), margen: margen.toFixed(2) };
}

/** La orden de la empresa, abierta (no entregada), bloqueada para registrar en ella. */
export async function ordenAbierta(c: PoolClient, id: string, empresaId: string) {
  const o = (await c.query<{ etapa: string; numero: string }>("SELECT etapa, numero::text FROM ap_ordenes WHERE id = $1 AND empresa_id = $2 FOR UPDATE", [id, empresaId])).rows[0];
  if (!o) throw new ErrorNegocio("Orden no encontrada", 404);
  if (o.etapa === "ENTREGADO") throw new ErrorNegocio("La orden ya fue entregada", 409);
  return o;
}

/** Saca un material del inventario de la sucursal como consumo interno (con existencia suficiente) y lo anota en la orden con el costo de ese momento. */
export async function consumirMaterial(c: PoolClient, d: { ordenId: string; numero: string; empresaId: string; usuario: string; sucursalId: string; productoId: string; cantidad: Decimal; nota: string | null }) {
  if (!(await c.query("SELECT 1 FROM sucursales WHERE id = $1 AND empresa_id = $2", [d.sucursalId, d.empresaId])).rowCount) throw new ErrorNegocio("Sucursal no válida");
  if (!(await c.query("SELECT 1 FROM productos WHERE id = $1 AND empresa_id = $2", [d.productoId, d.empresaId])).rowCount) throw new ErrorNegocio("Producto no encontrado", 404);
  const almacen = await almacenDe(c, d.sucursalId);
  const hay = new Decimal((await c.query<{ cantidad: string }>("SELECT cantidad::text FROM existencias WHERE almacen_id = $1 AND producto_id = $2", [almacen, d.productoId])).rows[0]?.cantidad ?? 0);
  if (hay.lt(d.cantidad)) throw new ErrorNegocio(`No hay existencia suficiente en el inventario (hay ${hay.toString()})`, 409);
  const motivo = `AutoPaint OT-${d.numero.padStart(4, "0")}`;
  const aj = await crearAjuste(c, { sucursalId: d.sucursalId, almacenId: almacen, usuarioId: d.usuario, motivo, origen: "MANUAL", lineas: [{ productoId: d.productoId, tipo: "CONSUMO_INTERNO", cantidad: d.cantidad.neg(), nota: motivo }] });
  const costo = new Decimal(aj.valor).abs().div(d.cantidad).toDecimalPlaces(4);
  await c.query(
    `INSERT INTO ap_orden_materiales (id, orden_id, producto_id, sucursal_id, cantidad, costo_unitario, ajuste_id, nota, usuario_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [uuidv7(), d.ordenId, d.productoId, d.sucursalId, d.cantidad.toFixed(3), costo.toFixed(4), aj.id, d.nota || null, d.usuario]);
}

export async function rutasCentralAutopaintMateriales(app: FastifyInstance) {
  app.get("/central/autopaint/ordenes/:id/materiales", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const e = empresaDe(req);
    const o = (await pool.query(
      `SELECT o.id, o.numero::text AS numero, v.placa, v.marca, v.modelo, COALESCE(c.subtotal, o.total)::text AS ingreso
         FROM ap_ordenes o JOIN ap_vehiculos v ON v.id = o.vehiculo_id LEFT JOIN ap_cotizaciones c ON c.id = o.cotizacion_id
        WHERE o.id = $1 AND o.empresa_id = $2`, [id, e])).rows[0];
    if (!o) throw new ErrorNegocio("Orden no encontrada", 404);
    const lineas = (await pool.query(
      `SELECT m.id, p.nombre, p.sku, p.unidad_base AS unidad, m.cantidad::text AS cantidad, m.costo_unitario::text AS "costoUnitario",
              ROUND(m.cantidad * m.costo_unitario, 2)::text AS costo, m.creado_en AS fecha, m.nota
         FROM ap_orden_materiales m JOIN productos p ON p.id = m.producto_id WHERE m.orden_id = $1 ORDER BY m.creado_en`, [id])).rows;
    const k = (await pool.query(`SELECT mano_obra::text AS "manoObra", repuestos::text, otros::text FROM ap_orden_costos WHERE orden_id = $1`, [id])).rows[0] ?? { manoObra: "0", repuestos: "0", otros: "0" };
    const materiales = lineas.reduce((s, l) => s.plus(l.costo), new Decimal(0));
    return { orden: o, lineas, materiales: materiales.toFixed(2), costos: k, ...rentabilidad(o.ingreso, materiales, k.manoObra, k.repuestos, k.otros) };
  });

  /** Registrar un material gastado: sale del inventario de la sucursal (sin existencia suficiente no se registra). */
  app.post("/central/autopaint/ordenes/:id/materiales", async (req, rep) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const b = z.object({ productoId: uuid, sucursalId: uuid, cantidad: z.number().positive().max(1_000_000), nota: z.string().trim().max(200).nullable().default(null) }).parse(req.body);
    const e = empresaDe(req);
    const usuario = uuid.parse(req.headers["x-usuario-id"]);
    await enTransaccion(async (c) => {
      const o = await ordenAbierta(c, id, e);
      await consumirMaterial(c, { ordenId: id, numero: o.numero, empresaId: e, usuario, sucursalId: b.sucursalId, productoId: b.productoId, cantidad: new Decimal(b.cantidad), nota: b.nota });
    });
    rep.code(201);
    return { ok: true };
  });

  app.put("/central/autopaint/ordenes/:id/costos", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const m = z.number().min(0).max(100_000_000);
    const b = z.object({ manoObra: m, repuestos: m, otros: m }).parse(req.body);
    if (!(await pool.query("SELECT 1 FROM ap_ordenes WHERE id = $1 AND empresa_id = $2", [id, empresaDe(req)])).rowCount) throw new ErrorNegocio("Orden no encontrada", 404);
    await pool.query(
      `INSERT INTO ap_orden_costos (orden_id, mano_obra, repuestos, otros) VALUES ($1,$2,$3,$4)
       ON CONFLICT (orden_id) DO UPDATE SET mano_obra = EXCLUDED.mano_obra, repuestos = EXCLUDED.repuestos, otros = EXCLUDED.otros, actualizado_en = now()`,
      [id, b.manoObra.toFixed(2), b.repuestos.toFixed(2), b.otros.toFixed(2)]);
    return { ok: true };
  });

  /** Rentabilidad de las órdenes creadas en el mes: ingreso sin ITBIS, costos y margen de cada una y el total. */
  app.get("/central/autopaint/rentabilidad", async (req) => {
    const f = z.object({ mes: z.string().regex(/^\d{4}-\d{2}$/).optional() }).parse(req.query);
    const r = await pool.query(
      `SELECT o.id, o.numero::text AS numero, o.etapa, v.placa, v.marca, v.modelo, o.trabajo,
              COALESCE(c.subtotal, o.total)::text AS ingreso,
              COALESCE((SELECT SUM(ROUND(m.cantidad * m.costo_unitario, 2)) FROM ap_orden_materiales m WHERE m.orden_id = o.id), 0)::text AS materiales,
              COALESCE(k.mano_obra, 0)::text AS "manoObra", COALESCE(k.repuestos, 0)::text AS repuestos, COALESCE(k.otros, 0)::text AS otros
         FROM ap_ordenes o JOIN ap_vehiculos v ON v.id = o.vehiculo_id
         LEFT JOIN ap_cotizaciones c ON c.id = o.cotizacion_id LEFT JOIN ap_orden_costos k ON k.orden_id = o.id
        WHERE o.empresa_id = $1
          AND o.creado_en >= COALESCE(($2::text || '-01')::date, date_trunc('month', now())::date)
          AND o.creado_en < COALESCE(($2::text || '-01')::date, date_trunc('month', now())::date) + INTERVAL '1 month'
        ORDER BY o.creado_en DESC LIMIT 500`, [empresaDe(req), f.mes ?? null]);
    const filas = r.rows.map((o) => ({ ...o, ...rentabilidad(o.ingreso, o.materiales, o.manoObra, o.repuestos, o.otros) }));
    const suma = (k: string) => filas.reduce((s, o) => s.plus(o[k]), new Decimal(0));
    const ingreso = suma("ingreso");
    const t = rentabilidad(ingreso, suma("materiales"), suma("manoObra"), suma("repuestos"), suma("otros"));
    return { ordenes: filas, total: { ingreso: ingreso.toFixed(2), ...t } };
  });
}
