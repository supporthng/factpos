import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Decimal } from "decimal.js";
import { pool, enTransaccion, ErrorNegocio } from "../db.js";
import { sucursalesDe } from "../sesion.js";
import { aplicarAbono } from "./cxc-aplicar.js";
import { emitirRecibo } from "./venta-plazos.js";
import { construirRutaCobranza } from "./central-cobranza.js";

/**
 * App del cobrador (mueblería). El celular baja SU ruta del día, y lo que hace en la calle (cobros y visitas) lo guarda con su
 * propio identificador y lo envía cuando hay internet. Un envío repetido devuelve el resultado ya guardado: el cobro no se duplica.
 *  - El cobro es un abono normal a la cuenta del cliente (con recibo numerado), igual que en la oficina.
 *  - Una visita es una gestión de cobranza (promesa de pago, no localizado, etc.).
 * Pide el permiso «admin.cobranza» (también para leer).
 */
const uuid = z.string().uuid();
const fechaZ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");
const monto = z.string().regex(/^\d+(\.\d{1,2})?$/, "Monto inválido");
const hoyRD = () => new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);

const Cobro = z.object({
  id: uuid, tipo: z.literal("COBRO"), hechaEn: z.string().datetime({ offset: true }), planId: uuid, monto,
  formaPago: z.enum(["EFECTIVO", "TRANSFERENCIA", "CHEQUE"]).default("EFECTIVO"), referencia: z.string().trim().max(40).optional(), nota: z.string().trim().max(200).optional(),
});
const Gestion = z.object({
  id: uuid, tipo: z.literal("GESTION"), hechaEn: z.string().datetime({ offset: true }), planId: uuid,
  medio: z.enum(["LLAMADA", "VISITA", "MENSAJE", "OTRO"]).default("VISITA"), resultado: z.enum(["PROMESA", "NO_LOCALIZADO", "SIN_PAGO", "OTRO"]),
  nota: z.string().trim().max(500).optional(), promesaFecha: fechaZ.optional(), promesaMonto: monto.optional(), proximaFecha: fechaZ.optional(),
});
export const OperacionSchema = z.discriminatedUnion("tipo", [Cobro, Gestion]);
export type Operacion = z.infer<typeof OperacionSchema>;

export async function rutasCentralCobrador(app: FastifyInstance) {
  const empresaDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-empresa-id"]);
  const usuarioDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-usuario-id"]);

  /** Mi ruta: los planes que me asignaron con cuotas vencidas, por vencer o con promesa para hoy */
  app.get("/central/cobrador/ruta", async (req) => {
    const q = z.object({ dias: z.coerce.number().int().min(0).max(30).default(3) }).parse(req.query);
    const filas = await construirRutaCobranza(empresaDe(req), sucursalesDe(req), { dias: q.dias, cobradorId: usuarioDe(req), ordenRuta: true });
    return { generadaEn: new Date().toISOString(), hoy: hoyRD(), filas };
  });

  /** Lo que he cobrado hoy (para entregar el dinero): por forma de pago */
  app.get("/central/cobrador/hoy", async (req) => {
    const r = await pool.query(
      `SELECT r.forma_pago AS "formaPago", COUNT(*)::int AS cobros, SUM(r.monto)::text AS total
         FROM recibos_ingreso r JOIN sucursales s ON s.id = r.sucursal_id
        WHERE s.empresa_id = $1 AND r.usuario_id = $2 AND r.creado_en >= ($3::date + interval '4 hours') AND r.creado_en < ($3::date + interval '28 hours')
        GROUP BY r.forma_pago ORDER BY r.forma_pago`, [empresaDe(req), usuarioDe(req), hoyRD()]);
    const e = await pool.query(
      `SELECT COALESCE(SUM(monto), 0)::text AS t FROM cobranza_entregas WHERE empresa_id = $1 AND cobrador_id = $2 AND fecha = $3`, [empresaDe(req), usuarioDe(req), hoyRD()]);
    return { fecha: hoyRD(), formas: r.rows, entregado: e.rows[0].t as string };
  });

  /**
   * Recibe lo hecho en la calle. Cada operación se procesa sola: si una falla (p. ej. el cliente ya pagó en la oficina y el cobro
   * pasaría de lo que debe) las demás siguen, y el resultado de cada una vuelve al celular.
   */
  app.post("/central/cobrador/sincronizar", async (req) => {
    const empresaId = empresaDe(req);
    const usuarioId = usuarioDe(req);
    const { operaciones } = z.object({ operaciones: z.array(z.unknown()).max(200) }).parse(req.body);
    const resultados: { id: string | null; ok: boolean; [k: string]: unknown }[] = [];
    for (const cruda of operaciones) {
      const p = OperacionSchema.safeParse(cruda);
      if (!p.success) {
        const id = (cruda as { id?: unknown })?.id;
        resultados.push({ id: typeof id === "string" ? id : null, ok: false, error: "Operación inválida", definitivo: true });
        continue;
      }
      const op = p.data;
      try {
        resultados.push({ id: op.id, ...(await procesar(empresaId, usuarioId, op, sucursalesDe(req))) });
      } catch (e) {
        if (!(e instanceof ErrorNegocio)) throw e;
        resultados.push({ id: op.id, ok: false, error: e.message, definitivo: true }); // no se reintenta: el cobrador la ve como rechazada
      }
    }
    return { resultados };
  });
}

async function procesar(empresaId: string, usuarioId: string, op: Operacion, permitidas: string[] | null): Promise<{ ok: true; [k: string]: unknown }> {
  return enTransaccion(async (c) => {
    // Mismo identificador = misma operación: se devuelve lo que ya se hizo
    await c.query("SELECT pg_advisory_xact_lock(hashtext('cobrador_op:' || $1))", [op.id]);
    const previa = (await c.query<{ resultado: { ok: true } }>("SELECT resultado FROM cobrador_operaciones WHERE id = $1", [op.id])).rows[0];
    if (previa) return { ...previa.resultado, repetida: true };

    const plan = (await c.query<{ cliente_id: string; sucursal_id: string | null }>(
      `SELECT p.cliente_id, v.sucursal_id FROM cxc_planes p LEFT JOIN ventas v ON v.id = p.venta_id
        WHERE p.id = $1 AND p.empresa_id = $2 AND p.estado = 'ACTIVO'`, [op.planId, empresaId])).rows[0];
    if (!plan) throw new ErrorNegocio("El plan ya no está activo (pudo haberse saldado o cancelado)", 404);
    if (permitidas && plan.sucursal_id && !permitidas.includes(plan.sucursal_id)) throw new ErrorNegocio("Ese cliente es de una sucursal a la que no tiene acceso", 403);

    let resultado: { ok: true; [k: string]: unknown };
    if (op.tipo === "COBRO") {
      const valor = new Decimal(op.monto);
      if (valor.lte(0)) throw new ErrorNegocio("El monto debe ser mayor que cero");
      await c.query("SELECT 1 FROM clientes WHERE id = $1 AND empresa_id = $2 FOR UPDATE", [plan.cliente_id, empresaId]);
      const saldo = new Decimal((await c.query("SELECT COALESCE(SUM(monto), 0) AS s FROM cxc_movimientos WHERE cliente_id = $1", [plan.cliente_id])).rows[0].s);
      if (valor.gt(saldo)) throw new ErrorNegocio(`El cliente debe RD$ ${saldo.toFixed(2)}: el cobro de RD$ ${valor.toFixed(2)} es mayor (¿ya pagó en la oficina?)`);
      const suc = plan.sucursal_id ?? (await c.query<{ id: string }>("SELECT id FROM sucursales WHERE empresa_id = $1 AND activo ORDER BY tipo = 'ALMACEN', codigo LIMIT 1", [empresaId])).rows[0]?.id;
      if (!suc) throw new ErrorNegocio("No hay una sucursal activa donde registrar el cobro");
      const partes = await aplicarAbono(c, {
        clienteId: plan.cliente_id, sucursalId: suc, usuarioId, monto: valor, formaPago: op.formaPago, referencia: op.referencia ?? null,
        notas: op.nota ?? `Cobro en ruta (${op.hechaEn})`, modo: "CUENTA",
      });
      const rec = await emitirRecibo(c, {
        sucursalId: suc, tipo: "ABONO", clienteId: plan.cliente_id, ventaId: partes.find((x) => x.ventaId)?.ventaId ?? null, monto: valor, formaPago: op.formaPago,
        referencia: op.referencia ?? null, saldoAnterior: saldo, saldoNuevo: saldo.minus(valor), aplicaciones: partes, usuarioId,
      });
      // El cobro también queda en el historial de gestiones del plan
      await c.query(
        `INSERT INTO cobranza_gestiones (id, empresa_id, plan_id, cliente_id, tipo, resultado, nota, usuario_id, creada_en) VALUES ($1,$2,$3,$4,'VISITA','PAGO',$5,$6,$7)`,
        [op.id, empresaId, op.planId, plan.cliente_id, `Cobro RD$ ${valor.toFixed(2)} · ${rec.codigo}`, usuarioId, op.hechaEn]);
      resultado = { ok: true, recibo: rec.codigo, reciboId: rec.id, saldoNuevo: saldo.minus(valor).toFixed(2) };
    } else {
      if (op.resultado === "PROMESA" && !op.promesaFecha) throw new ErrorNegocio("Indique la fecha en que el cliente prometió pagar");
      await c.query(
        `INSERT INTO cobranza_gestiones (id, empresa_id, plan_id, cliente_id, tipo, resultado, nota, promesa_fecha, promesa_monto, proxima_fecha, usuario_id, creada_en)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [op.id, empresaId, op.planId, plan.cliente_id, op.medio, op.resultado, op.nota || null, op.resultado === "PROMESA" ? op.promesaFecha : null,
         op.resultado === "PROMESA" ? op.promesaMonto ?? null : null, op.proximaFecha ?? null, usuarioId, op.hechaEn]);
      resultado = { ok: true };
    }
    await c.query("INSERT INTO cobrador_operaciones (id, empresa_id, usuario_id, tipo, hecha_en, resultado) VALUES ($1,$2,$3,$4,$5,$6::jsonb)",
      [op.id, empresaId, usuarioId, op.tipo, op.hechaEn, JSON.stringify(resultado)]);
    return resultado;
  });
}
