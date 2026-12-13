import { pool, ErrorNegocio } from "../db.js";
import { estadoLicencia } from "./cliente.js";

/**
 * Plan «Emprendedores» (FactPOS Lite): un negocio pequeño en un solo equipo (caja, servidor y administración juntos).
 * Se reconoce por el nombre del plan de la licencia (el portal ya lo trae); sin licencia o con otro plan no cambia nada.
 *
 *   · 250 comprobantes e-CF por mes (todos los tipos: facturas, notas de crédito, anulados). Las facturas sin comprobante no cuentan.
 *   · Un administrador y 2 usuarios más (3 en total).
 *   · Una sola sucursal y una sola caja: eso ya lo limita la licencia (sucursales y cajas del plan).
 */
export const LIMITES_EMPRENDEDORES = { ecfMes: 250, usuarios: 3, avisoEcf: 200 } as const;

/** En el celular, con este plan, solo se ve el resumen de ventas (por hora, formas de pago y más vendidos) y los reportes de ventas. */
export const SECCIONES_MOVIL_LITE = ["resumen", "reportes"] as const;

const plano = (t?: string | null) => (t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** «Emprendedores» puesto a mano en el portal, o «Onetech Emprendedores» cuando la licencia se compró en Onetech. */
export const esNombreEmprendedores = (nombre?: string | null) => ["emprendedores", "onetech emprendedores"].includes(plano(nombre));

export async function esPlanEmprendedores(): Promise<boolean> {
  try { return esNombreEmprendedores((await estadoLicencia()).datos?.plan); } catch { return false; }
}

type Q = { query: typeof pool.query };

/** Comprobantes e-CF del mes en curso (hora de Santo Domingo). Los rechazados por la DGII no cuentan: no llegaron a emitirse. */
export async function ecfDelMes(c: Q): Promise<number> {
  const r = await c.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM ecf_documentos
      WHERE estado <> 'RECHAZADO'
        AND creado_en >= date_trunc('month', now() AT TIME ZONE 'America/Santo_Domingo') AT TIME ZONE 'America/Santo_Domingo'`);
  return r.rows[0].n;
}

/**
 * Antes de emitir un e-CF nuevo. Al llegar al tope ese mes no se emiten más comprobantes (se puede seguir facturando sin
 * comprobante). Las notas de crédito (E34) cuentan pero nunca se bloquean: anular una factura ya emitida es una obligación fiscal.
 */
export async function verificarCupoEcf(c: Q, tipoEcf: string) {
  if (tipoEcf === "E34" || !(await esPlanEmprendedores())) return;
  const n = await ecfDelMes(c);
  if (n >= LIMITES_EMPRENDEDORES.ecfMes) {
    throw new ErrorNegocio(
      `Su plan Emprendedores permite ${LIMITES_EMPRENDEDORES.ecfMes} comprobantes electrónicos (e-CF) al mes y ya se emitieron ${n}. ` +
      "Puede seguir facturando sin comprobante, o pasar a un plan con más comprobantes.", 402);
  }
}

/** Al crear o reactivar un usuario: un administrador y 2 usuarios más. */
export async function verificarCupoUsuario(c: Q, empresaId: string, opciones: { rolId?: string | null; excluirUsuarioId?: string } = {}) {
  if (!(await esPlanEmprendedores())) return;
  const n = (await c.query<{ n: number }>(
    "SELECT COUNT(*)::int AS n FROM usuarios WHERE empresa_id = $1 AND activo AND ($2::uuid IS NULL OR id <> $2)",
    [empresaId, opciones.excluirUsuarioId ?? null])).rows[0].n;
  if (n >= LIMITES_EMPRENDEDORES.usuarios) {
    throw new ErrorNegocio(`Su plan Emprendedores permite ${LIMITES_EMPRENDEDORES.usuarios} usuarios (un administrador y 2 más) y ya los tiene. Desactive uno para agregar otro.`, 402);
  }
  if (opciones.rolId) {
    const esAdmin = (await c.query("SELECT 1 FROM roles WHERE id = $1 AND '*' = ANY(permisos)", [opciones.rolId])).rowCount;
    if (esAdmin) {
      const otro = (await c.query(
        `SELECT 1 FROM usuarios u JOIN roles ro ON ro.id = u.rol_id
          WHERE u.empresa_id = $1 AND u.activo AND '*' = ANY(ro.permisos) AND ($2::uuid IS NULL OR u.id <> $2) LIMIT 1`,
        [empresaId, opciones.excluirUsuarioId ?? null])).rowCount;
      if (otro) throw new ErrorNegocio("Su plan Emprendedores tiene un solo administrador.", 402);
    }
  }
}

/** Para la pantalla: cuánto lleva usado el plan este mes. null si la licencia no es del plan Emprendedores. */
export async function usoEmprendedores() {
  if (!(await esPlanEmprendedores())) return null;
  const usuarios = (await pool.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM usuarios WHERE activo")).rows[0].n;
  return { plan: "Emprendedores", ecfMes: await ecfDelMes(pool), limiteEcf: LIMITES_EMPRENDEDORES.ecfMes, avisoEcf: LIMITES_EMPRENDEDORES.avisoEcf, usuarios, limiteUsuarios: LIMITES_EMPRENDEDORES.usuarios };
}
