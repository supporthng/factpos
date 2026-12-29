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

/**
 * FactPOS Discoteca Lite: el mismo plan Emprendedores con la edición Discoteca. Igual que Lite (250 e-CF al mes, un solo
 * administrador, un servidor), pero con más usuarios: la caja, la puerta, la barra y las meseras con su terminal.
 */
export const LIMITES_DISCOTECA_LITE = { ecfMes: 250, usuarios: 10, avisoEcf: 200 } as const;

/** En el celular, con este plan, solo se ve el resumen de ventas (por hora, formas de pago y más vendidos) y los reportes de ventas. */
export const SECCIONES_MOVIL_LITE = ["resumen", "reportes"] as const;

const plano = (t?: string | null) => (t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** «Emprendedores» puesto a mano en el portal, o «Onetech Emprendedores» cuando la licencia se compró en Onetech. */
export const esNombreEmprendedores = (nombre?: string | null) => ["emprendedores", "onetech emprendedores"].includes(plano(nombre));

/**
 * FactPOS Lite es una VERSIÓN del programa (la que instala «FactPOS-MonoCaja-Setup.exe»), no un plan de la licencia:
 * el instalador deja FACTPOS_VERSION=LITE en el .env y con eso ya es Lite, con o sin licencia.
 * (Una licencia con el plan «Emprendedores» también la activa, como antes.)
 */
export const esVersionLiteInstalada = () => (process.env.FACTPOS_VERSION ?? "").trim().toUpperCase() === "LITE";

export async function esPlanEmprendedores(): Promise<boolean> {
  if (esVersionLiteInstalada()) return true;
  try { return esNombreEmprendedores((await estadoLicencia()).datos?.plan); } catch { return false; }
}

/** Límites del plan: los de Lite, o los de Discoteca Lite si la licencia es de la edición Discoteca. */
async function limitesDelPlan() {
  try {
    const d = (await estadoLicencia()).datos;
    if (esNombreEmprendedores(d?.plan) && d?.edicion === "DISCOTECA") return LIMITES_DISCOTECA_LITE;
  } catch { /* sin licencia: límites de Lite */ }
  if (esVersionLiteInstalada()) {
    // Versión Lite instalada: el rubro de la empresa decide si es la de Discoteca (se elige después de instalar).
    try {
      const r = await pool.query<{ t: string | null }>("SELECT tipo_negocio AS t FROM empresas ORDER BY id LIMIT 1");
      if (r.rows[0]?.t === "DISCOTECA") return LIMITES_DISCOTECA_LITE;
    } catch { /* sin empresa todavía */ }
  }
  return LIMITES_EMPRENDEDORES;
}

/** ¿Es el plan Emprendedores con la edición Discoteca (FactPOS Discoteca Lite)? */
export async function esDiscotecaLite(): Promise<boolean> {
  return (await limitesDelPlan()) === LIMITES_DISCOTECA_LITE;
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
      `FactPOS Lite permite ${LIMITES_EMPRENDEDORES.ecfMes} comprobantes electrónicos (e-CF) al mes y ya se emitieron ${n}. ` +
      "Puede seguir facturando sin comprobante, o pasar a la versión completa de FactPOS.", 402);
  }
}

/** Al crear o reactivar un usuario: un administrador y los demás hasta el tope del plan (2 más en Lite; más en Discoteca Lite). */
export async function verificarCupoUsuario(c: Q, empresaId: string, opciones: { rolId?: string | null; excluirUsuarioId?: string } = {}) {
  if (!(await esPlanEmprendedores())) return;
  const tope = (await limitesDelPlan()).usuarios;
  const n = (await c.query<{ n: number }>(
    "SELECT COUNT(*)::int AS n FROM usuarios WHERE empresa_id = $1 AND activo AND ($2::uuid IS NULL OR id <> $2)",
    [empresaId, opciones.excluirUsuarioId ?? null])).rows[0].n;
  if (n >= tope) {
    throw new ErrorNegocio(`FactPOS Lite permite ${tope} usuarios (un administrador y ${tope - 1} más) y ya los tiene. Desactive uno para agregar otro.`, 402);
  }
  if (opciones.rolId) {
    const esAdmin = (await c.query("SELECT 1 FROM roles WHERE id = $1 AND '*' = ANY(permisos)", [opciones.rolId])).rowCount;
    if (esAdmin) {
      const otro = (await c.query(
        `SELECT 1 FROM usuarios u JOIN roles ro ON ro.id = u.rol_id
          WHERE u.empresa_id = $1 AND u.activo AND '*' = ANY(ro.permisos) AND ($2::uuid IS NULL OR u.id <> $2) LIMIT 1`,
        [empresaId, opciones.excluirUsuarioId ?? null])).rowCount;
      if (otro) throw new ErrorNegocio("FactPOS Lite tiene un solo administrador.", 402);
    }
  }
}

/** Para la pantalla: cuánto lleva usado el plan este mes. null si la licencia no es del plan Emprendedores. */
export async function usoEmprendedores() {
  if (!(await esPlanEmprendedores())) return null;
  const usuarios = (await pool.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM usuarios WHERE activo")).rows[0].n;
  const lim = await limitesDelPlan();
  return { plan: "Lite", ecfMes: await ecfDelMes(pool), limiteEcf: lim.ecfMes, avisoEcf: lim.avisoEcf, usuarios, limiteUsuarios: lim.usuarios };
}
