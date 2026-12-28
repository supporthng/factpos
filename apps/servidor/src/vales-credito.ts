import type { PoolClient } from "pg";
import { Decimal } from "decimal.js";
import { randomBytes } from "node:crypto";
import { uuidv7, tieneModulo } from "@factpos/compartido";
import { ErrorNegocio } from "./db.js";
import { encolarFilas } from "./sync/outbox.js";
import { pedirCentral, syncActiva } from "./sync/sucursal.js";

/**
 * Vales de crédito (tiendas con el módulo BOUTIQUE): una devolución no devuelve efectivo; queda un vale con código para
 * escanear, que el cliente aplica al pagar otra prenda. Tiene plazo (vales_config.plazo_dias, 30 por defecto) y un saldo:
 * si la prenda nueva cuesta menos, lo que sobra sigue en el mismo vale.
 */
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin 0/O/1/I: se lee y se digita sin confusión
export const PREFIJO_VALE = "VAL-";
export const esCodigoVale = (s: string | null | undefined) => !!s && /^VAL-[A-HJ-NP-Z2-9]{8}$/.test(s.toUpperCase());
const codigoNuevo = () => PREFIJO_VALE + Array.from(randomBytes(8), (b) => ALFABETO[b % ALFABETO.length]).join("");
const hoyRD = () => new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);

export async function empresaUsaVales(c: PoolClient, empresaId: string): Promise<boolean> {
  const r = (await c.query<{ t: string; m: string[] }>("SELECT tipo_negocio AS t, modulos_extra AS m FROM empresas WHERE id = $1", [empresaId])).rows[0];
  return !!r && (tieneModulo("BOUTIQUE", r.t, r.m) || tieneModulo("NOCTURNO", r.t, r.m)); // boutique: devoluciones; discoteca: depósito de reservas
}

export async function plazoVale(c: PoolClient, empresaId: string): Promise<number> {
  return (await c.query<{ d: number }>("SELECT plazo_dias AS d FROM vales_config WHERE empresa_id = $1", [empresaId])).rows[0]?.d ?? 30;
}

export type Vale = { id: string; codigo: string; monto: string; saldo: string; venceEn: string };

export async function emitirVale(c: PoolClient, a: { empresaId: string; sucursalId: string; monto: Decimal; ventaOrigenId: string | null; notaCreditoId: string | null; clienteId: string | null; venceEn?: string }): Promise<Vale> {
  const dias = await plazoVale(c, a.empresaId);
  for (let intento = 0; intento < 5; intento++) {
    const codigo = codigoNuevo();
    const id = uuidv7();
    const r = await c.query<{ vence: string }>(
      `INSERT INTO vales_credito (id, empresa_id, sucursal_id, codigo, monto, saldo, venta_origen_id, nota_credito_id, cliente_id, vence_en)
       VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8, COALESCE($11::date, $9::date + $10::int))
       ON CONFLICT (empresa_id, codigo) DO NOTHING RETURNING vence_en::text AS vence`,
      [id, a.empresaId, a.sucursalId, codigo, a.monto.toFixed(2), a.ventaOrigenId, a.notaCreditoId, a.clienteId, hoyRD(), dias, a.venceEn ?? null]);
    if (r.rowCount) { await encolarFilas(c, "vales_credito", [id]); return { id, codigo, monto: a.monto.toFixed(2), saldo: a.monto.toFixed(2), venceEn: r.rows[0].vence }; }
  }
  throw new ErrorNegocio("No se pudo generar el código del vale; intente de nuevo", 500);
}

/** Aplica `monto` del vale a una venta: valida plazo y saldo y lo descuenta (con bloqueo, para que no se use dos veces). */
export async function aplicarVale(c: PoolClient, a: { empresaId: string; codigo: string; monto: Decimal; ventaId: string; sucursalId: string }): Promise<Vale> {
  const v = (await c.query<{ id: string; codigo: string; monto: string; saldo: string; vence: string }>(
    "SELECT id, codigo, monto::text, saldo::text, vence_en::text AS vence FROM vales_credito WHERE empresa_id = $1 AND codigo = $2 FOR UPDATE", [a.empresaId, a.codigo.toUpperCase()])).rows[0];
  if (!v) throw new ErrorNegocio(`El vale ${a.codigo} no existe`, 404);
  // Mismo cobro repetido (la caja reintenta con la misma venta): no se descuenta dos veces
  const ya = (await c.query<{ n: string }>("SELECT COALESCE(sum(monto),0)::text AS n FROM vale_usos WHERE vale_id = $1 AND venta_id = $2", [v.id, a.ventaId])).rows[0].n;
  if (new Decimal(ya).gt(0)) return { id: v.id, codigo: v.codigo, monto: v.monto, saldo: v.saldo, venceEn: v.vence };
  if (v.vence < hoyRD()) throw new ErrorNegocio(`El vale ${v.codigo} venció el ${v.vence}`, 409);
  if (a.monto.lte(0)) throw new ErrorNegocio("Monto de vale inválido");
  if (a.monto.gt(v.saldo)) throw new ErrorNegocio(`El vale ${v.codigo} solo tiene RD$ ${v.saldo} de saldo`, 409);
  await c.query("UPDATE vales_credito SET saldo = saldo - $2 WHERE id = $1", [v.id, a.monto.toFixed(2)]);
  await c.query("INSERT INTO vale_usos (id, vale_id, venta_id, sucursal_id, monto) VALUES ($1,$2,$3,$4,$5)", [uuidv7(), v.id, a.ventaId, a.sucursalId, a.monto.toFixed(2)]);
  return { id: v.id, codigo: v.codigo, monto: v.monto, saldo: new Decimal(v.saldo).minus(a.monto).toFixed(2), venceEn: v.vence };
}

/** Estado de un vale para mostrarlo en la caja: saldo, vencimiento y si todavía se puede usar. */
export async function consultarVale(c: PoolClient, empresaId: string, codigo: string): Promise<Vale & { vigente: boolean }> {
  const v = (await c.query<{ id: string; codigo: string; monto: string; saldo: string; vence: string }>(
    "SELECT id, codigo, monto::text, saldo::text, vence_en::text AS vence FROM vales_credito WHERE empresa_id = $1 AND codigo = $2", [empresaId, codigo.toUpperCase()])).rows[0];
  if (!v) throw new ErrorNegocio(`El vale ${codigo.toUpperCase()} no existe`, 404);
  const vigente = v.vence >= hoyRD() && new Decimal(v.saldo).gt(0);
  return { id: v.id, codigo: v.codigo, monto: v.monto, saldo: v.saldo, venceEn: v.vence, vigente };
}

/** Suma dinero a un vale ya emitido (pulsera de consumo recargable) y le renueva el vencimiento. */
export async function recargarVale(c: PoolClient, a: { empresaId: string; codigo: string; monto: Decimal; venceEn: string }): Promise<Vale> {
  const v = (await c.query<{ id: string; codigo: string; monto: string; saldo: string; vence: string }>(
    `UPDATE vales_credito SET monto = monto + $3, saldo = saldo + $3, vence_en = GREATEST(vence_en, $4::date)
      WHERE empresa_id = $1 AND codigo = $2 RETURNING id, codigo, monto::text, saldo::text, vence_en::text AS vence`,
    [a.empresaId, a.codigo.toUpperCase(), a.monto.toFixed(2), a.venceEn])).rows[0];
  if (!v) throw new ErrorNegocio(`El vale ${a.codigo.toUpperCase()} no existe`, 404);
  return { id: v.id, codigo: v.codigo, monto: v.monto, saldo: v.saldo, venceEn: v.vence };
}

/** La venta no se pudo completar: el uso se reversa (se anota un uso negativo; nada se borra) y el saldo vuelve al vale. */
export async function reversarUsoVale(c: PoolClient, a: { empresaId: string; codigo: string; ventaId: string; sucursalId: string }): Promise<void> {
  const v = (await c.query<{ id: string }>("SELECT id FROM vales_credito WHERE empresa_id = $1 AND codigo = $2 FOR UPDATE", [a.empresaId, a.codigo.toUpperCase()])).rows[0];
  if (!v) return;
  const neto = new Decimal((await c.query<{ n: string }>("SELECT COALESCE(sum(monto),0)::text AS n FROM vale_usos WHERE vale_id = $1 AND venta_id = $2", [v.id, a.ventaId])).rows[0].n);
  if (neto.lte(0)) return;
  await c.query("UPDATE vales_credito SET saldo = saldo + $2 WHERE id = $1", [v.id, neto.toFixed(2)]);
  await c.query("INSERT INTO vale_usos (id, vale_id, venta_id, sucursal_id, monto) VALUES ($1,$2,$3,$4,$5)", [uuidv7(), v.id, a.ventaId, a.sucursalId, neto.negated().toFixed(2)]);
}

/**
 * Con central, el saldo de los vales lo lleva la central: así el vale sirve en cualquier sucursal y no se usa dos veces.
 * Sin central (una sola sucursal), se usa la base local.
 */
const SIN_CENTRAL = "Sin conexión con la central: el vale de crédito no se puede usar ahora. Cobre con otra forma de pago o intente de nuevo cuando haya conexión.";
async function enCentral<T>(ruta: string, init?: RequestInit): Promise<T> {
  try { return (await pedirCentral(ruta, init)) as T; }
  catch (e) {
    const err = e as Error & { estado?: number };
    if (err.estado && err.estado < 500) {
      const msg = err.message.replace(/^La central respondió \d+: /, "");
      // Un vale recién emitido tarda unos segundos en llegar a la central
      throw new ErrorNegocio(err.estado === 404 && /no existe/.test(msg) ? `${msg}. Si se acaba de emitir, espere un minuto a que se sincronice e intente de nuevo.` : msg, err.estado);
    }
    throw new ErrorNegocio(SIN_CENTRAL, 503);
  }
}
export async function consultarValeRed(c: PoolClient, a: { empresaId: string; sucursalId: string; codigo: string }) {
  if (!syncActiva()) return consultarVale(c, a.empresaId, a.codigo);
  return enCentral<Vale & { vigente: boolean }>(`/central/sync/vales/${encodeURIComponent(a.codigo)}?sucursalId=${a.sucursalId}`);
}
export async function aplicarValeRed(c: PoolClient, a: { empresaId: string; codigo: string; monto: Decimal; ventaId: string; sucursalId: string }) {
  if (!syncActiva()) return aplicarVale(c, a);
  return enCentral<Vale>("/central/sync/vales/usar", { method: "POST", body: JSON.stringify({ sucursalId: a.sucursalId, codigo: a.codigo, monto: a.monto.toFixed(2), ventaId: a.ventaId }) });
}
export async function recargarValeRed(c: PoolClient, a: { empresaId: string; sucursalId: string; codigo: string; monto: Decimal; venceEn: string }) {
  if (!syncActiva()) return recargarVale(c, a);
  return enCentral<Vale>("/central/sync/vales/recargar", { method: "POST", body: JSON.stringify({ sucursalId: a.sucursalId, codigo: a.codigo, monto: a.monto.toFixed(2), venceEn: a.venceEn }) });
}
export async function reversarUsoValeRed(c: PoolClient, a: { empresaId: string; codigo: string; ventaId: string; sucursalId: string }) {
  if (!syncActiva()) return reversarUsoVale(c, a);
  await enCentral("/central/sync/vales/reversar", { method: "POST", body: JSON.stringify({ sucursalId: a.sucursalId, codigo: a.codigo, ventaId: a.ventaId }) });
}
