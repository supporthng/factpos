import { enTransaccion, ErrorNegocio } from "../db.js";
import { anularVenta } from "../rutas/facturas.js";

/**
 * En el servidor de la SUCURSAL: ejecuta las anulaciones que se pidieron desde la nube o el celular.
 * Usa la misma función de siempre (inventario, devolución del dinero y nota de crédito), con el usuario que la pidió
 * como supervisor (la nube ya comprobó que tiene el permiso). Necesita un turno abierto en la sucursal para registrar
 * la devolución: si no hay, la solicitud espera y se reintenta en la siguiente vuelta (vence a las 24 horas en la nube).
 */
export interface SolicitudAnulacion { id: string; ventaId: string; motivo: string; usuarioId: string }
export interface ResultadoAnulacion { estado: "APLICADA" | "FALLIDA" | "ESPERA"; mensaje: string }
type Pedir = (ruta: string, init?: RequestInit) => Promise<unknown>;

class SinTurno extends Error {}

export async function ejecutarAnulacion(s: SolicitudAnulacion, sucursalId: string): Promise<ResultadoAnulacion> {
  try {
    await enTransaccion(async (c) => {
      const v = await c.query<{ caja_id: string }>("SELECT caja_id FROM ventas WHERE id = $1 AND sucursal_id = $2", [s.ventaId, sucursalId]);
      if (!v.rowCount) throw new ErrorNegocio("Factura no encontrada en esta sucursal", 404);
      // La devolución del dinero se registra en un turno abierto: el de la caja de la factura o, si no, el de otra caja de la sucursal
      const t = await c.query<{ caja_id: string }>(
        `SELECT caja_id FROM turnos WHERE sucursal_id = $1 AND estado = 'ABIERTO' ORDER BY (caja_id = $2) DESC, abierto_en LIMIT 1`,
        [sucursalId, v.rows[0].caja_id]);
      if (!t.rowCount) throw new SinTurno();
      await anularVenta(c, { cajaId: t.rows[0].caja_id, ventaId: s.ventaId, usuarioId: s.usuarioId, supervisorId: s.usuarioId, motivo: s.motivo, corregir: false });
    });
    void import("../correo/envios.js").then((m) => m.procesarEnvios()).catch(() => {}); // aviso por correo de la anulación, al instante; si falla no afecta la anulación
    return { estado: "APLICADA", mensaje: "Anulada en la sucursal" };
  } catch (e) {
    if (e instanceof SinTurno) return { estado: "ESPERA", mensaje: "Esperando que se abra una caja en la sucursal" };
    const m = (e as Error).message ?? "";
    if (/ya fue anulada/i.test(m)) return { estado: "APLICADA", mensaje: "La factura ya estaba anulada" };
    if (/turno abierto/i.test(m)) return { estado: "ESPERA", mensaje: "Esperando que se abra una caja en la sucursal" };
    // Una regla del negocio que no se cumple (devoluciones parciales, etc.): no se reintenta, se muestra el motivo
    if (e instanceof ErrorNegocio) return { estado: "FALLIDA", mensaje: m.slice(0, 300) };
    // Cualquier otro error (base ocupada, usuario que aún no llegó a la sucursal…): se reintenta en la siguiente vuelta
    return { estado: "ESPERA", mensaje: "Se reintenta en la siguiente consulta" };
  }
}

/** Atiende lo pendiente que trajo la descarga y avisa cada resultado a la nube. Nunca detiene la sincronización. */
export async function atenderAnulaciones(pedir: Pedir, sucursalId: string, pendientes: SolicitudAnulacion[] | undefined) {
  for (const s of pendientes ?? []) {
    const r = await ejecutarAnulacion(s, sucursalId);
    await pedir(`/central/sync/anulaciones/${s.id}/resultado`, { method: "POST", body: JSON.stringify({ sucursalId, ...r }) }).catch(() => {});
  }
}
