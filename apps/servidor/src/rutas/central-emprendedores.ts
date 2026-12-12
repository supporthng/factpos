import type { FastifyInstance } from "fastify";
import { usoEmprendedores } from "../licencia/emprendedores.js";

/** Plan Emprendedores (FactPOS Lite): lo usado este mes. Con otro plan devuelve { plan: null }. */
export async function rutasCentralEmprendedores(app: FastifyInstance) {
  app.get("/central/emprendedores/uso", async () => (await usoEmprendedores()) ?? { plan: null });
}
