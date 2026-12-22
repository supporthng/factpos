import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pool } from "../db.js";
import { contextoCaja } from "../contexto.js";
import { consultarValeRed, empresaUsaVales, esCodigoVale } from "../vales-credito.js";
import { ErrorNegocio } from "../db.js";

/** La caja consulta un vale de crédito antes de aplicarlo al cobro (solo lee; el saldo se descuenta al registrar la venta). */
export async function rutasCajaVales(app: FastifyInstance) {
  app.get("/cajas/:cajaId/vales-credito/:codigo", async (req, rep) => {
    const { cajaId, codigo } = z.object({ cajaId: z.string().uuid(), codigo: z.string().trim().min(4).max(20) }).parse(req.params);
    const ctx = await contextoCaja(cajaId);
    const c = await pool.connect();
    try {
      if (!(await empresaUsaVales(c, ctx.empresaId))) throw new ErrorNegocio("Los vales de crédito son del módulo de boutique", 409);
      if (!esCodigoVale(codigo)) throw new ErrorNegocio("Ese no es un código de vale (empieza con VAL-)", 400);
      rep.header("cache-control", "no-store");
      return await consultarValeRed(c, { empresaId: ctx.empresaId, sucursalId: ctx.sucursalId, codigo });
    } finally { c.release(); }
  });
}
