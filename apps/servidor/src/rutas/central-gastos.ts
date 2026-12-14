import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { uuidv7 } from "@factpos/compartido";
import { pool, ErrorNegocio } from "../db.js";

const uuid = z.string().uuid();
const empresaDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-empresa-id"]);

export const CATEGORIAS_GASTO_NEGOCIO = ["Alquiler", "Servicios", "Sueldos", "Suministros", "Transporte", "Mantenimiento", "Impuestos", "Otros"] as const;
export const FORMAS_PAGO_GASTO = ["EFECTIVO", "TRANSFERENCIA", "TARJETA", "CHEQUE"] as const;

/** Gastos del negocio: lo que ya se pagó (alquiler, luz, sueldos…). No son cuentas por pagar. */
export async function rutasCentralGastos(app: FastifyInstance) {
  app.get("/central/gastos", async (req) => {
    const f = z.object({ mes: z.string().regex(/^\d{4}-\d{2}$/).optional() }).parse(req.query);
    const e = empresaDe(req);
    const r = await pool.query(
      `SELECT id, fecha, concepto, categoria, forma_pago AS "formaPago", monto::text AS monto, nota
         FROM gastos_negocio
        WHERE empresa_id = $1 AND NOT anulado
          AND fecha >= COALESCE(($2::text || '-01')::date, date_trunc('month', now())::date)
          AND fecha < COALESCE(($2::text || '-01')::date, date_trunc('month', now())::date) + INTERVAL '1 month'
        ORDER BY fecha DESC, creado_en DESC LIMIT 1000`, [e, f.mes ?? null]);
    const total = r.rows.reduce((s, x) => s + Number(x.monto), 0);
    return { categorias: CATEGORIAS_GASTO_NEGOCIO, formasPago: FORMAS_PAGO_GASTO, total: total.toFixed(2), gastos: r.rows };
  });

  app.post("/central/gastos", async (req, rep) => {
    const b = z.object({
      fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      concepto: z.string().trim().min(2).max(120),
      categoria: z.enum(CATEGORIAS_GASTO_NEGOCIO),
      formaPago: z.enum(FORMAS_PAGO_GASTO),
      monto: z.number().positive().max(100_000_000),
      nota: z.string().trim().max(200).nullable().default(null),
    }).parse(req.body);
    const usuario = z.string().uuid().safeParse(req.headers["x-usuario-id"]).data ?? null;
    const id = uuidv7();
    await pool.query(
      `INSERT INTO gastos_negocio (id, empresa_id, fecha, concepto, categoria, forma_pago, monto, nota, usuario_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, empresaDe(req), b.fecha, b.concepto, b.categoria, b.formaPago, b.monto.toFixed(2), b.nota || null, usuario]);
    rep.code(201);
    return { id };
  });

  /** No se borra: se anula, para que quede el rastro. */
  app.delete("/central/gastos/:id", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const r = await pool.query("UPDATE gastos_negocio SET anulado = TRUE WHERE id = $1 AND empresa_id = $2 AND NOT anulado", [id, empresaDe(req)]);
    if (!r.rowCount) throw new ErrorNegocio("Gasto no encontrado", 404);
    return { ok: true };
  });
}
