import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { uuidv7, tieneModulo } from "@factpos/compartido";
import { pool, enTransaccion, ErrorNegocio } from "../db.js";
import { sucursalesDe } from "../sesion.js";
import { consultarValeRed, emitirVale, recargarValeRed } from "../vales-credito.js";
import { contextoCaja } from "../contexto.js";
import { encolarFilas } from "../sync/outbox.js";
import { turnoAbierto } from "./caja-movimientos.js";
import { Decimal } from "decimal.js";
import { randomInt } from "node:crypto";

/**
 * Discoteca y bar nocturno (módulo NOCTURNO): la noche (evento con aforo), la puerta (entradas que cobran o son cortesía, y salidas),
 * botellas guardadas para otra noche y reservas de mesa con depósito. Las mesas y cuentas son las del módulo MESAS.
 * Pide el permiso «admin.nocturno» y que la empresa tenga el módulo encendido (Datos de la empresa).
 * El cobro de la entrada no se hace aquí: la pantalla manda la venta a una caja («por cobrar») y aquí solo se guarda su número.
 */
const uuid = z.string().uuid();
const FORMAS = ["EFECTIVO", "TARJETA", "TRANSFERENCIA", "OTRO"] as const;

export async function rutasNocturno(app: FastifyInstance) {
  const empresaDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-empresa-id"]);
  const usuarioDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-usuario-id"]);

  // Sin el módulo encendido, nada de esto responde
  app.addHook("preHandler", async (req) => {
    if (!req.url.startsWith("/central/nocturno")) return;
    const r = (await pool.query<{ t: string; m: string[] }>("SELECT tipo_negocio AS t, modulos_extra AS m FROM empresas WHERE id = $1", [empresaDe(req)])).rows[0];
    if (!r || !tieneModulo("NOCTURNO", r.t, r.m)) throw new ErrorNegocio("El módulo de discoteca no está activado: se enciende en Datos de la empresa", 409);
  });

  const hoyRD = () => new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
  const sumarDias = (iso: string, d: number) => new Date(Date.parse(iso + "T12:00:00Z") + d * 864e5).toISOString().slice(0, 10);
  /** El efectivo que se recibe (depósito de reserva, recarga de pulsera) entra a la gaveta del turno abierto de la caja elegida */
  const efectivoACaja = async (c: import("pg").PoolClient, req: { headers: Record<string, unknown> }, cajaId: string, monto: Decimal, concepto: string) => {
    const ctx = await contextoCaja(cajaId, c);
    if (!(await c.query("SELECT 1 FROM sucursales WHERE id = $1 AND empresa_id = $2", [ctx.sucursalId, empresaDe(req)])).rowCount) throw new ErrorNegocio("Caja no encontrada", 404);
    const turnoId = await turnoAbierto(c, cajaId, true);
    const id = uuidv7();
    await c.query("INSERT INTO movimientos_caja (id, sucursal_id, turno_id, tipo, monto, concepto, usuario_id) VALUES ($1,$2,$3,'DEPOSITO',$4,$5,$6)",
      [id, ctx.sucursalId, turnoId, monto.toFixed(2), concepto, usuarioDe(req)]);
    await encolarFilas(c, "movimientos_caja", [id]);
  };
  const sucursalValida = async (req: { headers: Record<string, unknown> }, sucursalId: string | undefined) => {
    const permitidas = sucursalesDe(req);
    const r = await pool.query<{ id: string }>(
      `SELECT id FROM sucursales WHERE empresa_id = $1 AND activo AND ($2::uuid IS NULL OR id = $2) AND ($3::uuid[] IS NULL OR id = ANY($3::uuid[]))
        ORDER BY tipo = 'ALMACEN', codigo LIMIT 1`, [empresaDe(req), sucursalId ?? null, permitidas]);
    if (!r.rows[0]) throw new ErrorNegocio("Sucursal no válida");
    return r.rows[0].id;
  };
  const eventoDeLaEmpresa = async (req: { headers: Record<string, unknown> }, id: string) => {
    const e = (await pool.query<{ id: string; estado: string; aforo: number; sucursal_id: string }>(
      `SELECT e.id, e.estado, e.aforo, e.sucursal_id FROM disco_eventos e JOIN sucursales s ON s.id = e.sucursal_id
        WHERE e.id = $1 AND s.empresa_id = $2 AND ($3::uuid[] IS NULL OR s.id = ANY($3::uuid[]))`, [id, empresaDe(req), sucursalesDe(req)])).rows[0];
    if (!e) throw new ErrorNegocio("Noche no encontrada", 404);
    return e;
  };

  // ------------------------------------------------------------------------------------------------ Tipos de entrada
  app.get("/central/nocturno/tipos-entrada", async (req) =>
    (await pool.query(
      `SELECT t.id, t.nombre, t.presentacion_id AS "presentacionId", t.activo,
              (SELECT x.precio::text FROM precios x JOIN listas_precio l ON l.id = x.lista_precio_id AND l.es_predeterminada
                WHERE x.presentacion_id = t.presentacion_id AND x.activo ORDER BY x.sucursal_id NULLS FIRST LIMIT 1) AS precio
         FROM disco_tipos_entrada t WHERE t.empresa_id = $1 ORDER BY t.activo DESC, t.nombre`, [empresaDe(req)])).rows);
  const Tipo = z.object({ nombre: z.string().trim().min(2, "Escriba el nombre de la entrada").max(60), presentacionId: uuid.nullish(), activo: z.boolean().default(true) });
  const presentacionValida = async (empresaId: string, id: string | null | undefined) => {
    if (!id) return;
    if (!(await pool.query("SELECT 1 FROM presentaciones pr JOIN productos po ON po.id = pr.producto_id WHERE pr.id = $1 AND po.empresa_id = $2", [id, empresaId])).rowCount)
      throw new ErrorNegocio("La presentación elegida no existe en el catálogo");
  };
  const duplicado = (e: unknown) => { if ((e as { code?: string }).code === "23505") throw new ErrorNegocio("Ya hay una entrada con ese nombre"); throw e; };
  app.post("/central/nocturno/tipos-entrada", async (req, rep) => {
    const b = Tipo.parse(req.body);
    await presentacionValida(empresaDe(req), b.presentacionId);
    const id = uuidv7();
    try { await pool.query("INSERT INTO disco_tipos_entrada (id, empresa_id, nombre, presentacion_id, activo) VALUES ($1,$2,$3,$4,$5)", [id, empresaDe(req), b.nombre, b.presentacionId ?? null, b.activo]); }
    catch (e) { duplicado(e); }
    rep.code(201);
    return { id };
  });
  app.put("/central/nocturno/tipos-entrada/:id", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = Tipo.parse(req.body);
    await presentacionValida(empresaDe(req), b.presentacionId);
    try {
      const r = await pool.query("UPDATE disco_tipos_entrada SET nombre = $3, presentacion_id = $4, activo = $5 WHERE id = $1 AND empresa_id = $2", [id, empresaDe(req), b.nombre, b.presentacionId ?? null, b.activo]);
      if (!r.rowCount) throw new ErrorNegocio("Entrada no encontrada", 404);
    } catch (e) { if (e instanceof ErrorNegocio) throw e; duplicado(e); }
    return { ok: true };
  });

  // ------------------------------------------------------------------------------------------------ La noche y la puerta
  const SQL_RESUMEN = `
    SELECT e.id, e.nombre, e.aforo, e.estado, e.abierto_en AS "abiertoEn", e.cerrado_en AS "cerradoEn", e.sucursal_id AS "sucursalId",
           COALESCE((SELECT SUM(cantidad) FILTER (WHERE sentido = 'ENTRA') FROM disco_ingresos WHERE evento_id = e.id), 0)::int AS entraron,
           COALESCE((SELECT SUM(cantidad) FILTER (WHERE sentido = 'SALE') FROM disco_ingresos WHERE evento_id = e.id), 0)::int AS salieron,
           COALESCE((SELECT jsonb_agg(jsonb_build_object('tipoEntradaId', x.tipo_entrada_id, 'nombre', x.nombre, 'cantidad', x.n, 'cobra', x.cobra) ORDER BY x.nombre)
                       FROM (SELECT i.tipo_entrada_id, COALESCE(t.nombre, 'Sin tipo') AS nombre, SUM(i.cantidad)::int AS n, (t.presentacion_id IS NOT NULL) AS cobra
                               FROM disco_ingresos i LEFT JOIN disco_tipos_entrada t ON t.id = i.tipo_entrada_id
                              WHERE i.evento_id = e.id AND i.sentido = 'ENTRA' GROUP BY i.tipo_entrada_id, t.nombre, t.presentacion_id) x), '[]'::jsonb) AS "porTipo"
      FROM disco_eventos e JOIN sucursales s ON s.id = e.sucursal_id`;
  /** La noche abierta de la sucursal (o null) con lo que lleva */
  app.get("/central/nocturno/noche", async (req) => {
    const { sucursalId } = z.object({ sucursalId: uuid.optional() }).parse(req.query);
    const suc = await sucursalValida(req, sucursalId);
    const r = await pool.query(`${SQL_RESUMEN} WHERE e.sucursal_id = $1 AND e.estado = 'ABIERTO' AND s.empresa_id = $2`, [suc, empresaDe(req)]);
    return r.rows[0] ?? null;
  });
  app.get("/central/nocturno/noches", async (req) => {
    const { sucursalId } = z.object({ sucursalId: uuid.optional() }).parse(req.query);
    const suc = await sucursalValida(req, sucursalId);
    return (await pool.query(`${SQL_RESUMEN} WHERE e.sucursal_id = $1 AND s.empresa_id = $2 ORDER BY e.abierto_en DESC LIMIT 30`, [suc, empresaDe(req)])).rows;
  });
  app.post("/central/nocturno/noche", async (req, rep) => {
    const b = z.object({ nombre: z.string().trim().min(2, "Escriba el nombre de la noche").max(80), aforo: z.coerce.number().int().min(0).max(100000).default(0), sucursalId: uuid.optional() }).parse(req.body);
    const suc = await sucursalValida(req, b.sucursalId);
    const id = uuidv7();
    try { await pool.query("INSERT INTO disco_eventos (id, sucursal_id, nombre, aforo, abierto_por) VALUES ($1,$2,$3,$4,$5)", [id, suc, b.nombre, b.aforo, usuarioDe(req)]); }
    catch (e) { if ((e as { code?: string }).code === "23505") throw new ErrorNegocio("Ya hay una noche abierta en esta sucursal: ciérrela primero"); throw e; }
    rep.code(201);
    return { id };
  });
  app.post("/central/nocturno/noche/:id/cerrar", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const e = await eventoDeLaEmpresa(req, id);
    if (e.estado !== "ABIERTO") throw new ErrorNegocio("Esa noche ya está cerrada");
    await pool.query("UPDATE disco_eventos SET estado = 'CERRADO', cerrado_en = now() WHERE id = $1", [id]);
    return { ok: true };
  });
  /** Una o varias personas que entran o salen. Si el aforo se llena, rechaza salvo que se confirme con `forzar`. */
  app.post("/central/nocturno/noche/:id/ingresos", async (req, rep) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = z.object({
      tipoEntradaId: uuid.nullish(), sentido: z.enum(["ENTRA", "SALE"]).default("ENTRA"), cantidad: z.coerce.number().int().min(1).max(500).default(1),
      porCobrarId: uuid.nullish(), forzar: z.boolean().default(false),
    }).parse(req.body);
    await enTransaccion(async (c) => {
      const e = (await c.query<{ estado: string; aforo: number }>(
        `SELECT e.estado, e.aforo FROM disco_eventos e JOIN sucursales s ON s.id = e.sucursal_id WHERE e.id = $1 AND s.empresa_id = $2 AND ($3::uuid[] IS NULL OR s.id = ANY($3::uuid[])) FOR UPDATE OF e`,
        [id, empresaDe(req), sucursalesDe(req)])).rows[0];
      if (!e) throw new ErrorNegocio("Noche no encontrada", 404);
      if (e.estado !== "ABIERTO") throw new ErrorNegocio("Esa noche ya está cerrada");
      if (b.tipoEntradaId && !(await c.query("SELECT 1 FROM disco_tipos_entrada WHERE id = $1 AND empresa_id = $2", [b.tipoEntradaId, empresaDe(req)])).rowCount) throw new ErrorNegocio("Entrada no encontrada", 404);
      const dentro = (await c.query<{ n: number }>(
        "SELECT COALESCE(SUM(CASE sentido WHEN 'ENTRA' THEN cantidad ELSE -cantidad END), 0)::int AS n FROM disco_ingresos WHERE evento_id = $1", [id])).rows[0].n;
      if (b.sentido === "SALE" && b.cantidad > dentro) throw new ErrorNegocio(`Solo hay ${dentro} ${dentro === 1 ? "persona" : "personas"} adentro`);
      if (b.sentido === "ENTRA" && e.aforo > 0 && dentro + b.cantidad > e.aforo && !b.forzar) throw new ErrorNegocio(`AFORO: con ${b.cantidad} más se pasa del aforo de ${e.aforo} (hay ${dentro} adentro)`, 409);
      await c.query("INSERT INTO disco_ingresos (id, evento_id, tipo_entrada_id, sentido, cantidad, por_cobrar_id, usuario_id) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [uuidv7(), id, b.sentido === "ENTRA" ? b.tipoEntradaId ?? null : null, b.sentido, b.cantidad, b.porCobrarId ?? null, usuarioDe(req)]);
    });
    rep.code(201);
    return { ok: true };
  });

  // ------------------------------------------------------------------------------------------------ Tragos en ml (recetas y botellas abiertas)
  /** Productos para armar recetas: tragos o cócteles que se venden y botellas (con volumen en ml) de las que salen. */
  app.get("/central/nocturno/productos-ml", async (req) => {
    const { buscar, soloBotellas } = z.object({ buscar: z.string().trim().max(40).optional(), soloBotellas: z.coerce.boolean().optional() }).parse(req.query);
    return (await pool.query(
      `SELECT pr.id AS "presentacionId", p.nombre || CASE WHEN pr.es_principal THEN '' ELSE ' · ' || pr.nombre END AS nombre, p.volumen_ml::text AS "volumenMl", p.costo_promedio::text AS costo
         FROM presentaciones pr JOIN productos p ON p.id = pr.producto_id
        WHERE p.empresa_id = $1 AND p.activo AND ($2::text IS NULL OR p.nombre ILIKE '%' || $2 || '%') AND (NOT COALESCE($3::boolean, false) OR COALESCE(p.volumen_ml, 0) > 0)
        ORDER BY p.nombre, pr.es_principal DESC LIMIT 40`, [empresaDe(req), buscar || null, soloBotellas ?? false])).rows;
  });
  app.get("/central/nocturno/recetas", async (req) => {
    return (await pool.query(
      `SELECT r.id, r.presentacion_id AS "presentacionId", r.nombre, r.activo,
              COALESCE((SELECT json_agg(json_build_object('presentacionId', i.ingrediente_presentacion_id, 'producto', ip.nombre, 'ml', i.ml::text) ORDER BY ip.nombre)
                          FROM disco_receta_items i JOIN presentaciones x ON x.id = i.ingrediente_presentacion_id JOIN productos ip ON ip.id = x.producto_id WHERE i.receta_id = r.id), '[]'::json) AS ingredientes
         FROM disco_recetas r WHERE r.empresa_id = $1 ORDER BY r.nombre`, [empresaDe(req)])).rows;
  });
  /** Crea o reemplaza la receta de un trago o cóctel. Cada ingrediente debe ser una botella con volumen (ml) definido en su ficha. */
  app.put("/central/nocturno/recetas", async (req) => {
    const b = z.object({
      presentacionId: uuid, nombre: z.string().trim().min(2).max(80), activo: z.boolean().default(true),
      ingredientes: z.array(z.object({ presentacionId: uuid, ml: z.coerce.number().positive().max(5000) })).min(1, "Agregue al menos un ingrediente").max(20),
    }).parse(req.body);
    if (new Set(b.ingredientes.map((i) => i.presentacionId)).size !== b.ingredientes.length) throw new ErrorNegocio("Un ingrediente está repetido");
    return enTransaccion(async (c) => {
      const ids = [b.presentacionId, ...b.ingredientes.map((i) => i.presentacionId)];
      const ok = (await c.query("SELECT pr.id FROM presentaciones pr JOIN productos p ON p.id = pr.producto_id WHERE p.empresa_id = $1 AND pr.id = ANY($2::uuid[])", [empresaDe(req), ids])).rowCount;
      if (ok !== new Set(ids).size) throw new ErrorNegocio("Algún producto no existe en esta empresa", 404);
      const sinMl = (await c.query<{ nombre: string }>(
        `SELECT p.nombre FROM presentaciones pr JOIN productos p ON p.id = pr.producto_id WHERE pr.id = ANY($1::uuid[]) AND COALESCE(p.volumen_ml, 0) <= 0`, [b.ingredientes.map((i) => i.presentacionId)])).rows[0];
      if (sinMl) throw new ErrorNegocio(`«${sinMl.nombre}» no tiene el volumen de la botella (ml) en su ficha`);
      const id = (await c.query<{ id: string }>(
        `INSERT INTO disco_recetas (id, empresa_id, presentacion_id, nombre, activo) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (empresa_id, presentacion_id) DO UPDATE SET nombre = EXCLUDED.nombre, activo = EXCLUDED.activo RETURNING id`, [uuidv7(), empresaDe(req), b.presentacionId, b.nombre, b.activo])).rows[0].id;
      await c.query("DELETE FROM disco_receta_items WHERE receta_id = $1", [id]);
      for (const i of b.ingredientes) await c.query("INSERT INTO disco_receta_items (receta_id, ingrediente_presentacion_id, ml) VALUES ($1,$2,$3)", [id, i.presentacionId, i.ml]);
      return { id };
    });
  });
  /** Conteo físico de las botellas abiertas (ml) al abrir o al cerrar la noche. */
  app.put("/central/nocturno/noche/:id/conteo-ml", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = z.object({ momento: z.enum(["APERTURA", "CIERRE"]), items: z.array(z.object({ presentacionId: uuid, ml: z.coerce.number().min(0).max(1000000) })).min(1).max(200) }).parse(req.body);
    await enTransaccion(async (c) => {
      const e = (await c.query("SELECT 1 FROM disco_eventos e JOIN sucursales s ON s.id = e.sucursal_id WHERE e.id = $1 AND s.empresa_id = $2 AND ($3::uuid[] IS NULL OR s.id = ANY($3::uuid[]))", [id, empresaDe(req), sucursalesDe(req)])).rowCount;
      if (!e) throw new ErrorNegocio("Noche no encontrada", 404);
      for (const i of b.items) await c.query(
        `INSERT INTO disco_conteo_ml (id, evento_id, presentacion_id, momento, ml, usuario_id) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (evento_id, presentacion_id, momento) DO UPDATE SET ml = EXCLUDED.ml, usuario_id = EXCLUDED.usuario_id, creado_en = now()`, [uuidv7(), id, i.presentacionId, b.momento, i.ml, usuarioDe(req)]);
    });
    return { ok: true };
  });
  /**
   * Consumo teórico de cada botella en la noche (lo vendido de cada receta × sus ml) contra el conteo físico:
   * esperado al cierre = apertura − consumo; diferencia = cierre contado − esperado (negativa = falta licor). Solo cuenta lo vendido en cuentas (mesas).
   */
  app.get("/central/nocturno/consumo-ml", async (req) => {
    const { nocheId, sucursalId } = z.object({ nocheId: uuid.optional(), sucursalId: uuid.optional() }).parse(req.query);
    const suc = await sucursalValida(req, sucursalId);
    const noche = (await pool.query<{ id: string; nombre: string; estado: string }>(
      `SELECT e.id, e.nombre, e.estado FROM disco_eventos e WHERE e.sucursal_id = $1 AND ($2::uuid IS NULL OR e.id = $2) ORDER BY e.abierto_en DESC LIMIT 1`, [suc, nocheId ?? null])).rows[0];
    if (!noche) return { noche: null, botellas: [] };
    const filas = (await pool.query<{ presentacionId: string; producto: string; volumenMl: string; costo: string | null; consumoMl: string; apertura: string | null; cierre: string | null }>(
      `WITH vend AS (
         SELECT i.ingrediente_presentacion_id AS pid, SUM(cl.cantidad * i.ml) AS ml
           FROM cuenta_lineas cl JOIN cuentas c ON c.id = cl.cuenta_id JOIN ventas v ON v.id = cl.venta_id JOIN disco_eventos e ON e.id = $1
           JOIN disco_recetas r ON r.presentacion_id = cl.presentacion_id AND r.activo AND r.empresa_id = $2 JOIN disco_receta_items i ON i.receta_id = r.id
          WHERE c.sucursal_id = e.sucursal_id AND NOT cl.anulada AND v.creado_en >= e.abierto_en AND v.creado_en <= COALESCE(e.cerrado_en, now())
            AND NOT EXISTS (SELECT 1 FROM ventas nc WHERE nc.venta_origen_id = v.id)
          GROUP BY i.ingrediente_presentacion_id)
       SELECT x.pid AS "presentacionId", p.nombre AS producto, p.volumen_ml::text AS "volumenMl", p.costo_promedio::text AS costo, COALESCE(vend.ml, 0)::text AS "consumoMl",
              (SELECT ml::text FROM disco_conteo_ml WHERE evento_id = $1 AND presentacion_id = x.pid AND momento = 'APERTURA') AS apertura,
              (SELECT ml::text FROM disco_conteo_ml WHERE evento_id = $1 AND presentacion_id = x.pid AND momento = 'CIERRE') AS cierre
         FROM (SELECT DISTINCT i.ingrediente_presentacion_id AS pid FROM disco_receta_items i JOIN disco_recetas r ON r.id = i.receta_id WHERE r.empresa_id = $2 AND r.activo) x
         JOIN presentaciones pr ON pr.id = x.pid JOIN productos p ON p.id = pr.producto_id LEFT JOIN vend ON vend.pid = x.pid ORDER BY p.nombre`, [noche.id, empresaDe(req)])).rows;
    const botellas = filas.map((f) => {
      const consumo = new Decimal(f.consumoMl), vol = new Decimal(f.volumenMl);
      const esperado = f.apertura !== null ? new Decimal(f.apertura).minus(consumo) : null;
      const diferencia = esperado && f.cierre !== null ? new Decimal(f.cierre).minus(esperado) : null;
      const costoMl = f.costo ? new Decimal(f.costo).div(vol) : null;
      return {
        presentacionId: f.presentacionId, producto: f.producto, volumenMl: f.volumenMl, consumoMl: consumo.toFixed(0), botellasEquivalentes: consumo.div(vol).toFixed(2),
        apertura: f.apertura, cierre: f.cierre, esperado: esperado?.toFixed(0) ?? null, diferencia: diferencia?.toFixed(0) ?? null,
        valorDiferencia: diferencia && costoMl ? diferencia.times(costoMl).toDecimalPlaces(2).toFixed(2) : null,
      };
    });
    return { noche: { id: noche.id, nombre: noche.nombre, estado: noche.estado }, botellas };
  });

  // ------------------------------------------------------------------------------------------------ Resumen de la noche
  /**
   * Cómo va (o cómo fue) la noche: puerta, consumo vendido en mesas (sin propina), por hora, por mesa, por mesero y por producto con su margen.
   * Cuenta lo vendido y cobrado en cuentas durante la noche; lo anulado y lo devuelto (nota de crédito) no entra.
   */
  app.get("/central/nocturno/resumen", async (req) => {
    const { nocheId, sucursalId } = z.object({ nocheId: uuid.optional(), sucursalId: uuid.optional() }).parse(req.query);
    const suc = await sucursalValida(req, sucursalId);
    const noche = (await pool.query<{ id: string; nombre: string; estado: string; aforo: number; abiertoEn: string; entraron: number; salieron: number }>(
      `SELECT e.id, e.nombre, e.estado, e.aforo, e.abierto_en AS "abiertoEn",
              COALESCE((SELECT SUM(cantidad) FILTER (WHERE sentido = 'ENTRA') FROM disco_ingresos WHERE evento_id = e.id), 0)::int AS entraron,
              COALESCE((SELECT SUM(cantidad) FILTER (WHERE sentido = 'SALE') FROM disco_ingresos WHERE evento_id = e.id), 0)::int AS salieron
         FROM disco_eventos e WHERE e.sucursal_id = $1 AND ($2::uuid IS NULL OR e.id = $2) ORDER BY e.abierto_en DESC LIMIT 1`, [suc, nocheId ?? null])).rows[0];
    if (!noche) return { noche: null };
    const lineas = (await pool.query<{ hora: number; mesa: string | null; cuentaId: string; mesero: string | null; producto: string; cantidad: string; importe: string; costo: string | null }>(
      `SELECT EXTRACT(hour FROM v.creado_en AT TIME ZONE 'America/Santo_Domingo')::int AS hora, c.mesa, cl.cuenta_id AS "cuentaId", u.nombre AS mesero, p.nombre AS producto,
              cl.cantidad::text, (cl.cantidad * cl.precio_unitario)::text AS importe, (cl.cantidad * pr.factor * p.costo_promedio)::text AS costo
         FROM cuenta_lineas cl JOIN cuentas c ON c.id = cl.cuenta_id JOIN ventas v ON v.id = cl.venta_id JOIN disco_eventos e ON e.id = $1
         JOIN presentaciones pr ON pr.id = cl.presentacion_id JOIN productos p ON p.id = pr.producto_id LEFT JOIN usuarios u ON u.id = cl.creada_por
        WHERE c.sucursal_id = e.sucursal_id AND NOT cl.anulada AND v.creado_en >= e.abierto_en AND v.creado_en <= COALESCE(e.cerrado_en, now())
          AND NOT EXISTS (SELECT 1 FROM ventas nc WHERE nc.venta_origen_id = v.id)`, [noche.id])).rows;
    const abiertas = (await pool.query<{ n: number; total: string }>(
      `SELECT count(DISTINCT cu.id)::int AS n, COALESCE(SUM(l.cantidad * l.precio_unitario), 0)::numeric(14,2)::text AS total
         FROM cuentas cu LEFT JOIN cuenta_lineas l ON l.cuenta_id = cu.id AND NOT l.anulada AND l.venta_id IS NULL WHERE cu.sucursal_id = $1 AND cu.estado = 'ABIERTA'`, [suc])).rows[0];
    const agrupar = (clave: (l: (typeof lineas)[number]) => string) => {
      const m = new Map<string, { importe: Decimal; costo: Decimal; cantidad: Decimal; cuentas: Set<string> }>();
      for (const l of lineas) {
        const k = clave(l), x = m.get(k) ?? { importe: new Decimal(0), costo: new Decimal(0), cantidad: new Decimal(0), cuentas: new Set<string>() };
        x.importe = x.importe.plus(l.importe); x.costo = x.costo.plus(l.costo ?? 0); x.cantidad = x.cantidad.plus(l.cantidad); x.cuentas.add(l.cuentaId); m.set(k, x);
      }
      return [...m.entries()].map(([nombre, x]) => ({ nombre, importe: x.importe.toFixed(2), cantidad: x.cantidad.toFixed(0), cuentas: x.cuentas.size,
        margen: x.importe.gt(0) && x.costo.gt(0) ? x.importe.minus(x.costo).div(x.importe).times(100).toDecimalPlaces(0).toString() : null }))
        .sort((a, b) => Number(b.importe) - Number(a.importe));
    };
    const total = lineas.reduce((a, l) => a.plus(l.importe), new Decimal(0));
    const costo = lineas.reduce((a, l) => a.plus(l.costo ?? 0), new Decimal(0));
    const cuentas = new Set(lineas.map((l) => l.cuentaId)).size;
    return {
      noche: { id: noche.id, nombre: noche.nombre, estado: noche.estado, aforo: noche.aforo, abiertoEn: noche.abiertoEn },
      puerta: { entraron: noche.entraron, salieron: noche.salieron, adentro: noche.entraron - noche.salieron },
      consumo: { total: total.toFixed(2), cuentas, ticketPromedio: cuentas ? total.div(cuentas).toFixed(2) : "0.00", costo: costo.toFixed(2), margenPct: total.gt(0) && costo.gt(0) ? total.minus(costo).div(total).times(100).toDecimalPlaces(0).toString() : null,
                 porPersona: noche.entraron ? total.div(noche.entraron).toFixed(2) : null },
      cuentasAbiertas: { n: abiertas.n, pendiente: abiertas.total },
      porHora: agrupar((l) => String(l.hora).padStart(2, "0")).sort((a, b) => Number(a.nombre) - Number(b.nombre)),
      porMesa: agrupar((l) => l.mesa ?? "Sin mesa").slice(0, 15),
      porMesero: agrupar((l) => l.mesero ?? "—").slice(0, 15),
      porProducto: agrupar((l) => l.producto).slice(0, 15),
    };
  });

  // ------------------------------------------------------------------------------------------------ Entradas con código QR
  const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin 0/O ni 1/I para que se lea bien
  const codigoTicket = () => "TK" + Array.from({ length: 10 }, () => ABC[randomInt(ABC.length)]).join("");
  /** Fecha comercial de una noche: la noche sigue hasta las 6 a. m., así que lo de la madrugada cuenta para el día anterior. */
  const FECHA_NOCHE = "((e.abierto_en AT TIME ZONE 'America/Santo_Domingo') - interval '6 hours')::date";
  const hhmm = (d: Date) => d.toLocaleTimeString("es-DO", { hour: "numeric", minute: "2-digit", timeZone: "America/Santo_Domingo" });
  /** Emite entradas: de venta (se cobraron por la caja), cortesías o de la lista de invitados. Cada una lleva su código único. */
  app.post("/central/nocturno/tickets", async (req, rep) => {
    const b = z.object({
      clase: z.enum(["VENTA", "CORTESIA", "INVITADO"]), tipoEntradaId: uuid.nullish(), cantidad: z.coerce.number().int().min(1).max(200).default(1),
      nombre: z.string().trim().max(80).nullish(), fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), porCobrarId: uuid.nullish(), sucursalId: uuid.optional(),
    }).parse(req.body);
    const suc = await sucursalValida(req, b.sucursalId);
    if (b.tipoEntradaId && !(await pool.query("SELECT 1 FROM disco_tipos_entrada WHERE id = $1 AND empresa_id = $2", [b.tipoEntradaId, empresaDe(req)])).rowCount) throw new ErrorNegocio("Entrada no encontrada", 404);
    const fecha = b.fecha ?? (await pool.query<{ d: string }>("SELECT (((now() AT TIME ZONE 'America/Santo_Domingo') - interval '6 hours')::date)::text AS d")).rows[0].d;
    const emitidos: { id: string; codigo: string }[] = [];
    await enTransaccion(async (c) => {
      for (let i = 0; i < b.cantidad; i++) {
        const id = uuidv7(), codigo = codigoTicket();
        await c.query(
          `INSERT INTO disco_tickets (id, empresa_id, sucursal_id, fecha, codigo, clase, tipo_entrada_id, nombre, por_cobrar_id, creado_por) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [id, empresaDe(req), suc, fecha, codigo, b.clase, b.tipoEntradaId ?? null, b.nombre ?? null, b.porCobrarId ?? null, usuarioDe(req)]);
        emitidos.push({ id, codigo });
      }
    });
    rep.code(201);
    return { fecha, tickets: emitidos };
  });
  app.get("/central/nocturno/tickets", async (req) => {
    const { fecha, sucursalId, buscar } = z.object({ fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), sucursalId: uuid.optional(), buscar: z.string().trim().max(40).optional() }).parse(req.query);
    const suc = await sucursalValida(req, sucursalId);
    return (await pool.query(
      `SELECT t.id, t.codigo, t.fecha::text, t.clase, t.estado, t.nombre, t.tipo_entrada_id AS "tipoEntradaId", te.nombre AS tipo, t.primera_entrada_en AS "primeraEntradaEn", t.anulado_motivo AS "anuladoMotivo"
         FROM disco_tickets t LEFT JOIN disco_tipos_entrada te ON te.id = t.tipo_entrada_id
        WHERE t.empresa_id = $1 AND t.sucursal_id = $2 AND t.fecha = COALESCE($3::date, (((now() AT TIME ZONE 'America/Santo_Domingo') - interval '6 hours')::date))
          AND ($4::text IS NULL OR t.codigo ILIKE '%' || $4 || '%' OR t.nombre ILIKE '%' || $4 || '%')
        ORDER BY t.creado_en DESC, t.codigo LIMIT 500`, [empresaDe(req), suc, fecha ?? null, buscar || null])).rows;
  });
  app.post("/central/nocturno/tickets/:id/anular", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const { motivo } = z.object({ motivo: z.string().trim().min(3, "Escriba el motivo").max(200) }).parse(req.body);
    await enTransaccion(async (c) => {
      const t = (await c.query<{ estado: string }>("SELECT estado FROM disco_tickets WHERE id = $1 AND empresa_id = $2 FOR UPDATE", [id, empresaDe(req)])).rows[0];
      if (!t) throw new ErrorNegocio("Entrada no encontrada", 404);
      if (t.estado !== "EMITIDO") throw new ErrorNegocio(t.estado === "ANULADO" ? "Esa entrada ya está anulada" : "Esa entrada ya se usó: no se puede anular");
      await c.query("UPDATE disco_tickets SET estado = 'ANULADO', anulado_motivo = $2 WHERE id = $1", [id, motivo]);
      await c.query("INSERT INTO disco_ticket_movs (id, ticket_id, accion, usuario_id) VALUES ($1,$2,'ANULA',$3)", [uuidv7(), id, usuarioDe(req)]);
    });
    return { ok: true };
  });
  /**
   * Escanear una entrada en la puerta. Se usa una sola vez: entra (EMITIDO → ADENTRO) y sale (ADENTRO → SALIO). El mismo código no entra dos veces
   * aunque lo escaneen dos puertas a la vez (la fila se bloquea). Volver a entrar después de salir pide `reingreso` (lo autoriza quien está en la puerta).
   * Respeta el aforo igual que la puerta normal y suma a la misma cuenta de personas adentro.
   */
  app.post("/central/nocturno/noche/:id/escanear", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = z.object({ codigo: z.string().trim().min(6).max(16).transform((x) => x.toUpperCase()), accion: z.enum(["ENTRA", "SALE"]).default("ENTRA"), reingreso: z.boolean().default(false), forzar: z.boolean().default(false) }).parse(req.body);
    return enTransaccion(async (c) => {
      const e = (await c.query<{ estado: string; aforo: number; fecha: string; sucursalId: string }>(
        `SELECT e.estado, e.aforo, ${FECHA_NOCHE}::text AS fecha, e.sucursal_id AS "sucursalId" FROM disco_eventos e JOIN sucursales s ON s.id = e.sucursal_id
          WHERE e.id = $1 AND s.empresa_id = $2 AND ($3::uuid[] IS NULL OR s.id = ANY($3::uuid[])) FOR UPDATE OF e`, [id, empresaDe(req), sucursalesDe(req)])).rows[0];
      if (!e) throw new ErrorNegocio("Noche no encontrada", 404);
      if (e.estado !== "ABIERTO") throw new ErrorNegocio("Esa noche ya está cerrada");
      const t = (await c.query<{ id: string; estado: string; fecha: string; nombre: string | null; clase: string; tipoEntradaId: string | null; sucursalId: string; primera: Date | null }>(
        `SELECT id, estado, fecha::text, nombre, clase, tipo_entrada_id AS "tipoEntradaId", sucursal_id AS "sucursalId", primera_entrada_en AS primera FROM disco_tickets WHERE codigo = $1 AND empresa_id = $2 FOR UPDATE`,
        [b.codigo, empresaDe(req)])).rows[0];
      if (!t) throw new ErrorNegocio("Ese código no es de una entrada de esta empresa", 404);
      if (t.sucursalId !== e.sucursalId) throw new ErrorNegocio("Esa entrada es de otra sucursal", 409);
      if (t.estado === "ANULADO") throw new ErrorNegocio("Entrada anulada: no vale", 409);
      if (t.fecha !== e.fecha) throw new ErrorNegocio(`Entrada de otra fecha (${t.fecha}): no vale para esta noche`, 409);
      const dentro = (await c.query<{ n: number }>("SELECT COALESCE(SUM(CASE sentido WHEN 'ENTRA' THEN cantidad ELSE -cantidad END), 0)::int AS n FROM disco_ingresos WHERE evento_id = $1", [id])).rows[0].n;
      let nuevo: string, accion: "ENTRA" | "SALE" | "REINGRESO";
      if (b.accion === "SALE") {
        if (t.estado !== "ADENTRO") throw new ErrorNegocio("Esa entrada no está adentro", 409);
        nuevo = "SALIO"; accion = "SALE";
      } else {
        if (t.estado === "ADENTRO") throw new ErrorNegocio(`USADA: esa entrada ya entró${t.primera ? ` a las ${hhmm(t.primera)}` : ""}`, 409);
        if (t.estado === "SALIO" && !b.reingreso) throw new ErrorNegocio("REINGRESO: esa entrada ya salió; para volver a entrar lo autoriza quien está en la puerta", 409);
        if (e.aforo > 0 && dentro + 1 > e.aforo && !b.forzar) throw new ErrorNegocio(`AFORO: se pasa del aforo de ${e.aforo} (hay ${dentro} adentro)`, 409);
        nuevo = "ADENTRO"; accion = t.estado === "SALIO" ? "REINGRESO" : "ENTRA";
      }
      await c.query("UPDATE disco_tickets SET estado = $2::varchar, primera_entrada_en = COALESCE(primera_entrada_en, CASE WHEN $2::varchar = 'ADENTRO' THEN now() END) WHERE id = $1", [t.id, nuevo]);
      await c.query("INSERT INTO disco_ticket_movs (id, ticket_id, accion, usuario_id) VALUES ($1,$2,$3,$4)", [uuidv7(), t.id, accion, usuarioDe(req)]);
      await c.query("INSERT INTO disco_ingresos (id, evento_id, tipo_entrada_id, sentido, cantidad, usuario_id) VALUES ($1,$2,$3,$4,1,$5)",
        [uuidv7(), id, b.accion === "ENTRA" ? t.tipoEntradaId : null, b.accion, usuarioDe(req)]);
      return { ok: true, estado: nuevo, nombre: t.nombre, clase: t.clase, dentro: dentro + (b.accion === "ENTRA" ? 1 : -1) };
    });
  });

  // ------------------------------------------------------------------------------------------------ Comisión de meseros
  /**
   * Lo que vendió cada mesero en las cuentas ya cobradas durante la noche (cantidad × precio de la cuenta, antes de propina), y su comisión.
   * Lo anulado o regalado no cuenta, y una venta que tiene nota de crédito (devuelta) tampoco comisiona. Se atribuye a quien puso cada producto en la cuenta.
   */
  app.get("/central/nocturno/comisiones", async (req) => {
    const { nocheId, sucursalId } = z.object({ nocheId: uuid.optional(), sucursalId: uuid.optional() }).parse(req.query);
    const suc = await sucursalValida(req, sucursalId);
    const noche = (await pool.query<{ id: string; nombre: string; estado: string; abierto_en: string }>(
      `SELECT e.id, e.nombre, e.estado, e.abierto_en FROM disco_eventos e JOIN sucursales s ON s.id = e.sucursal_id
        WHERE s.empresa_id = $1 AND e.sucursal_id = $2 AND ($3::uuid IS NULL OR e.id = $3) ORDER BY e.abierto_en DESC LIMIT 1`, [empresaDe(req), suc, nocheId ?? null])).rows[0];
    const pct = Number((await pool.query<{ p: string }>("SELECT comision_mesero_pct::text AS p FROM disco_config WHERE empresa_id = $1", [empresaDe(req)])).rows[0]?.p ?? 0);
    if (!noche) return { pct, noche: null, meseros: [], totalVentas: "0.00", totalComision: "0.00" };
    const filas = (await pool.query<{ usuarioId: string; nombre: string; ventas: string; cuentas: number }>(
      `SELECT cl.creada_por AS "usuarioId", u.nombre, ROUND(SUM(cl.cantidad * cl.precio_unitario), 2)::text AS ventas, COUNT(DISTINCT cl.cuenta_id)::int AS cuentas
         FROM cuenta_lineas cl JOIN cuentas c ON c.id = cl.cuenta_id JOIN ventas v ON v.id = cl.venta_id JOIN usuarios u ON u.id = cl.creada_por
         JOIN disco_eventos e ON e.id = $1
        WHERE c.sucursal_id = e.sucursal_id AND NOT cl.anulada AND v.creado_en >= e.abierto_en AND v.creado_en <= COALESCE(e.cerrado_en, now())
          AND NOT EXISTS (SELECT 1 FROM ventas nc WHERE nc.venta_origen_id = v.id)
        GROUP BY cl.creada_por, u.nombre ORDER BY SUM(cl.cantidad * cl.precio_unitario) DESC`, [noche.id])).rows;
    const meseros = filas.map((f) => ({ ...f, comision: new Decimal(f.ventas).times(pct).div(100).toDecimalPlaces(2).toFixed(2) }));
    return {
      pct, noche: { id: noche.id, nombre: noche.nombre, estado: noche.estado }, meseros,
      totalVentas: filas.reduce((a, f) => a.plus(f.ventas), new Decimal(0)).toFixed(2),
      totalComision: meseros.reduce((a, f) => a.plus(f.comision), new Decimal(0)).toFixed(2),
    };
  });
  app.put("/central/nocturno/comisiones", async (req) => {
    const b = z.object({ meseroPct: z.coerce.number().min(0).max(100) }).parse(req.body);
    await pool.query(
      `INSERT INTO disco_config (empresa_id, comision_mesero_pct) VALUES ($1, $2) ON CONFLICT (empresa_id) DO UPDATE SET comision_mesero_pct = EXCLUDED.comision_mesero_pct`,
      [empresaDe(req), b.meseroPct.toFixed(2)]);
    return { ok: true };
  });

  // ------------------------------------------------------------------------------------------------ Pulseras de consumo (prepago recargable)
  /** La pulsera es un vale de crédito recargable: lleva su código y se paga con él en la caja (campo del vale). Dura hasta 2 días después de la última carga. */
  const FormaPago = z.enum(FORMAS).default("EFECTIVO");
  const monto$ = z.string().regex(/^\d+(\.\d{1,2})?$/, "Monto inválido");
  app.post("/central/nocturno/pulseras", async (req, rep) => {
    const b = z.object({ clienteNombre: z.string().trim().max(80).nullish(), monto: monto$, formaPago: FormaPago, cajaId: uuid.nullish(), sucursalId: uuid.optional() }).parse(req.body);
    if (!(Number(b.monto) > 0)) throw new ErrorNegocio("La carga debe ser mayor que cero");
    const suc = await sucursalValida(req, b.sucursalId);
    const id = uuidv7();
    const r = await enTransaccion(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext('disco_pulseras:' || $1))", [suc]);
      const monto = new Decimal(b.monto);
      if (b.formaPago === "EFECTIVO" && b.cajaId) await efectivoACaja(c, req, b.cajaId, monto, `Carga de pulsera${b.clienteNombre ? ` de ${b.clienteNombre}` : ""}`.slice(0, 200));
      const vale = await emitirVale(c, { empresaId: empresaDe(req), sucursalId: suc, monto, ventaOrigenId: null, notaCreditoId: null, clienteId: null, venceEn: sumarDias(hoyRD(), 2) });
      const n = (await c.query<{ numero: string }>(
        `INSERT INTO disco_pulseras (id, sucursal_id, numero, vale_codigo, cliente_nombre, creada_por)
         VALUES ($1,$2,(SELECT COALESCE(MAX(numero),0)+1 FROM disco_pulseras WHERE sucursal_id = $2),$3,$4,$5) RETURNING numero::text`, [id, suc, vale.codigo, b.clienteNombre ?? null, usuarioDe(req)])).rows[0].numero;
      await c.query("INSERT INTO disco_recargas (id, pulsera_id, monto, forma_pago, usuario_id) VALUES ($1,$2,$3,$4,$5)", [uuidv7(), id, monto.toFixed(2), b.formaPago, usuarioDe(req)]);
      return { numero: n, codigo: vale.codigo, saldo: vale.saldo, venceEn: vale.venceEn };
    });
    rep.code(201);
    return { id, ...r };
  });
  app.post("/central/nocturno/pulseras/:id/recargar", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = z.object({ monto: monto$, formaPago: FormaPago, cajaId: uuid.nullish() }).parse(req.body);
    if (!(Number(b.monto) > 0)) throw new ErrorNegocio("La recarga debe ser mayor que cero");
    const p = (await pool.query<{ vale_codigo: string; sucursal_id: string; cliente_nombre: string | null }>(
      `SELECT p.vale_codigo, p.sucursal_id, p.cliente_nombre FROM disco_pulseras p JOIN sucursales s ON s.id = p.sucursal_id
        WHERE p.id = $1 AND s.empresa_id = $2 AND ($3::uuid[] IS NULL OR s.id = ANY($3::uuid[]))`, [id, empresaDe(req), sucursalesDe(req)])).rows[0];
    if (!p) throw new ErrorNegocio("Pulsera no encontrada", 404);
    const monto = new Decimal(b.monto);
    // El efectivo entra a la gaveta primero: si no hay turno abierto, nada cambia
    if (b.formaPago === "EFECTIVO" && b.cajaId) await enTransaccion((c) => efectivoACaja(c, req, b.cajaId!, monto, `Recarga de pulsera${p.cliente_nombre ? ` de ${p.cliente_nombre}` : ""}`.slice(0, 200)));
    const c = await pool.connect();
    try {
      const vale = await recargarValeRed(c, { empresaId: empresaDe(req), sucursalId: p.sucursal_id, codigo: p.vale_codigo, monto, venceEn: sumarDias(hoyRD(), 2) });
      await c.query("INSERT INTO disco_recargas (id, pulsera_id, monto, forma_pago, usuario_id) VALUES ($1,$2,$3,$4,$5)", [uuidv7(), id, monto.toFixed(2), b.formaPago, usuarioDe(req)]);
      return { saldo: vale.saldo, venceEn: vale.venceEn };
    } finally { c.release(); }
  });
  app.get("/central/nocturno/pulseras", async (req) => {
    const { sucursalId, buscar } = z.object({ sucursalId: uuid.optional(), buscar: z.string().trim().max(40).optional() }).parse(req.query);
    const filas = (await pool.query<{ id: string; numero: string; codigo: string; cliente: string | null; sucursal: string; cargado: string; creadaEn: string }>(
      `SELECT p.id, p.numero::text, p.vale_codigo AS codigo, p.cliente_nombre AS cliente, p.sucursal_id AS sucursal, p.creada_en AS "creadaEn",
              (SELECT COALESCE(SUM(r.monto), 0)::text FROM disco_recargas r WHERE r.pulsera_id = p.id) AS cargado
         FROM disco_pulseras p JOIN sucursales s ON s.id = p.sucursal_id
        WHERE s.empresa_id = $1 AND ($2::uuid[] IS NULL OR s.id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR s.id = $3)
          AND ($4::text IS NULL OR p.numero::text = $4 OR p.vale_codigo = upper($4) OR p.cliente_nombre ILIKE '%' || $4 || '%')
        ORDER BY p.creada_en DESC LIMIT 60`, [empresaDe(req), sucursalesDe(req), sucursalId ?? null, buscar || null])).rows;
    const c = await pool.connect();
    try {
      const out = [];
      for (const f of filas) {
        let saldo: string | null = null, venceEn: string | null = null, vigente = false;
        try { const v = await consultarValeRed(c, { empresaId: empresaDe(req), sucursalId: f.sucursal, codigo: f.codigo }); saldo = v.saldo; venceEn = v.venceEn; vigente = v.vigente; } catch { /* sin conexión: se muestra sin saldo */ }
        out.push({ ...f, saldo, venceEn, vigente });
      }
      return out;
    } finally { c.release(); }
  });

  // ------------------------------------------------------------------------------------------------ Promotores
  const Promotor = z.object({ nombre: z.string().trim().min(2, "Escriba el nombre").max(80), telefono: z.string().trim().max(30).nullish(), comisionMesa: z.string().regex(/^\d+(\.\d{1,2})?$/).default("0"), activo: z.boolean().default(true) });
  app.get("/central/nocturno/promotores", async (req) =>
    (await pool.query(`SELECT id, nombre, telefono, comision_mesa::text AS "comisionMesa", activo FROM disco_promotores WHERE empresa_id = $1 ORDER BY activo DESC, nombre`, [empresaDe(req)])).rows);
  app.post("/central/nocturno/promotores", async (req, rep) => {
    const b = Promotor.parse(req.body);
    const id = uuidv7();
    try { await pool.query("INSERT INTO disco_promotores (id, empresa_id, nombre, telefono, comision_mesa, activo) VALUES ($1,$2,$3,$4,$5,$6)", [id, empresaDe(req), b.nombre, b.telefono ?? null, b.comisionMesa, b.activo]); }
    catch (e) { if ((e as { code?: string }).code === "23505") throw new ErrorNegocio("Ya hay un promotor con ese nombre"); throw e; }
    rep.code(201);
    return { id };
  });
  app.put("/central/nocturno/promotores/:id", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = Promotor.parse(req.body);
    try {
      const r = await pool.query("UPDATE disco_promotores SET nombre = $3, telefono = $4, comision_mesa = $5, activo = $6 WHERE id = $1 AND empresa_id = $2", [id, empresaDe(req), b.nombre, b.telefono ?? null, b.comisionMesa, b.activo]);
      if (!r.rowCount) throw new ErrorNegocio("Promotor no encontrado", 404);
    } catch (e) { if (e instanceof ErrorNegocio) throw e; if ((e as { code?: string }).code === "23505") throw new ErrorNegocio("Ya hay un promotor con ese nombre"); throw e; }
    return { ok: true };
  });
  /** Mesas que llegaron (reservas marcadas «Llegó») por promotor en un rango de fechas, con lo que gana por mesa */
  app.get("/central/nocturno/promotores/reporte", async (req) => {
    const q = z.object({ desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), sucursalId: uuid.optional() }).parse(req.query);
    const filas = (await pool.query<{ id: string; nombre: string; comisionMesa: string; mesas: number; personas: number }>(
      `SELECT p.id, p.nombre, p.comision_mesa::text AS "comisionMesa", COUNT(r.id)::int AS mesas, COALESCE(SUM(r.personas), 0)::int AS personas
         FROM disco_promotores p
         LEFT JOIN (SELECT r.* FROM disco_reservas r JOIN sucursales s ON s.id = r.sucursal_id
                     WHERE s.empresa_id = $1 AND r.estado = 'LLEGO' AND r.fecha BETWEEN $2 AND $3 AND ($4::uuid[] IS NULL OR s.id = ANY($4::uuid[])) AND ($5::uuid IS NULL OR s.id = $5)) r ON r.promotor_id = p.id
        WHERE p.empresa_id = $1 GROUP BY p.id, p.nombre, p.comision_mesa HAVING COUNT(r.id) > 0 ORDER BY COUNT(r.id) DESC, p.nombre`,
      [empresaDe(req), q.desde, q.hasta, sucursalesDe(req), q.sucursalId ?? null])).rows;
    const promotores = filas.map((f) => ({ ...f, comision: new Decimal(f.comisionMesa).times(f.mesas).toFixed(2) }));
    return { promotores, totalMesas: promotores.reduce((a, f) => a + f.mesas, 0), totalComision: promotores.reduce((a, f) => a.plus(f.comision), new Decimal(0)).toFixed(2) };
  });

  // ------------------------------------------------------------------------------------------------ Botellas guardadas
  const SQL_BOTELLA = `
    SELECT b.id, b.numero::text, b.cliente_nombre AS cliente, b.telefono, b.botella, b.nivel, b.mesa, b.guardada_en AS "guardadaEn", b.vence_el::text AS "venceEl",
           b.estado, b.notas, b.sucursal_id AS "sucursalId", (b.estado = 'GUARDADA' AND b.vence_el < (now() AT TIME ZONE 'America/Santo_Domingo')::date) AS vencida
      FROM disco_botellas b JOIN sucursales s ON s.id = b.sucursal_id`;
  app.get("/central/nocturno/botellas", async (req) => {
    const { estado, sucursalId, buscar } = z.object({ estado: z.enum(["GUARDADA", "TODAS"]).default("GUARDADA"), sucursalId: uuid.optional(), buscar: z.string().trim().max(40).optional() }).parse(req.query);
    return (await pool.query(
      `${SQL_BOTELLA} WHERE s.empresa_id = $1 AND ($2::uuid[] IS NULL OR s.id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR s.id = $3)
         AND ($4 = 'TODAS' OR b.estado = 'GUARDADA')
         AND ($5::text IS NULL OR b.numero::text = $5 OR b.cliente_nombre ILIKE '%' || $5 || '%' OR b.telefono ILIKE '%' || $5 || '%' OR b.botella ILIKE '%' || $5 || '%')
        ORDER BY b.vence_el, b.numero LIMIT 300`, [empresaDe(req), sucursalesDe(req), sucursalId ?? null, estado, buscar || null])).rows;
  });
  app.post("/central/nocturno/botellas", async (req, rep) => {
    const b = z.object({
      clienteNombre: z.string().trim().min(2, "Escriba el nombre del cliente").max(80), telefono: z.string().trim().max(30).nullish(),
      botella: z.string().trim().min(2, "Escriba qué botella es").max(80), nivel: z.enum(["1/4", "1/2", "3/4"]), mesa: z.string().trim().max(30).nullish(),
      dias: z.coerce.number().int().min(1).max(365).default(30), notas: z.string().trim().max(300).nullish(), sucursalId: uuid.optional(),
    }).parse(req.body);
    const suc = await sucursalValida(req, b.sucursalId);
    const id = uuidv7();
    const n = await enTransaccion(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext('disco_botellas:' || $1))", [suc]);
      return (await c.query<{ numero: string; v: string }>(
        `INSERT INTO disco_botellas (id, sucursal_id, numero, cliente_nombre, telefono, botella, nivel, mesa, vence_el, notas, creada_por)
         VALUES ($1,$2,(SELECT COALESCE(MAX(numero),0)+1 FROM disco_botellas WHERE sucursal_id = $2),$3,$4,$5,$6,$7,(now() AT TIME ZONE 'America/Santo_Domingo')::date + $8::int,$9,$10)
         RETURNING numero::text, vence_el::text AS v`, [id, suc, b.clienteNombre, b.telefono ?? null, b.botella, b.nivel, b.mesa ?? null, b.dias, b.notas ?? null, usuarioDe(req)])).rows[0];
    });
    rep.code(201);
    return { id, numero: n.numero, venceEl: n.v };
  });
  app.post("/central/nocturno/botellas/:id/cerrar", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const { estado } = z.object({ estado: z.enum(["RETIRADA", "DESCARTADA"]) }).parse(req.body);
    const r = await pool.query(
      `UPDATE disco_botellas b SET estado = $3::varchar, cerrada_en = now() FROM sucursales s
        WHERE b.id = $1 AND s.id = b.sucursal_id AND s.empresa_id = $2 AND ($4::uuid[] IS NULL OR s.id = ANY($4::uuid[])) AND b.estado = 'GUARDADA'`,
      [id, empresaDe(req), estado, sucursalesDe(req)]);
    if (!r.rowCount) throw new ErrorNegocio("Esa botella ya no está guardada", 404);
    return { ok: true };
  });

  // ------------------------------------------------------------------------------------------------ Reservas de mesa
  const SQL_RESERVA = `
    SELECT r.id, r.numero::text, r.fecha::text, r.hora, r.mesa, r.mesa_id AS "mesaId", r.nombre, r.telefono, r.personas, r.deposito::text, r.forma_deposito AS "formaDeposito",
           r.consumo_minimo::text AS "consumoMinimo", r.botella, r.vale_codigo AS "valeCodigo", r.promotor_id AS "promotorId", (SELECT p.nombre FROM disco_promotores p WHERE p.id = r.promotor_id) AS promotor,
           (SELECT v.saldo::text FROM vales_credito v WHERE v.empresa_id = s.empresa_id AND v.codigo = r.vale_codigo) AS "valeSaldo", r.estado, r.notas, r.sucursal_id AS "sucursalId"
      FROM disco_reservas r JOIN sucursales s ON s.id = r.sucursal_id`;
  /** Mesas del plano del salón (para elegir la de una reserva), con la reserva de esa noche si ya tiene una. */
  app.get("/central/nocturno/mesas", async (req) => {
    const { sucursalId, fecha } = z.object({ sucursalId: uuid.optional(), fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.query);
    const suc = await sucursalValida(req, sucursalId);
    return (await pool.query(
      `SELECT m.id, m.nombre, m.zona, m.capacidad, m.forma,
              (SELECT r.nombre FROM disco_reservas r WHERE r.mesa_id = m.id AND r.estado IN ('PENDIENTE','LLEGO')
                  AND r.fecha = COALESCE($2::date, (now() AT TIME ZONE 'America/Santo_Domingo')::date) LIMIT 1) AS "reservadaPara"
         FROM mesas m WHERE m.sucursal_id = $1 AND m.activa ORDER BY m.zona, m.orden, m.nombre`, [suc, fecha ?? null])).rows;
  });
  app.get("/central/nocturno/reservas", async (req) => {
    const { desde, sucursalId, buscar } = z.object({ desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), sucursalId: uuid.optional(), buscar: z.string().trim().max(40).optional() }).parse(req.query);
    return (await pool.query(
      `${SQL_RESERVA} WHERE s.empresa_id = $1 AND ($2::uuid[] IS NULL OR s.id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR s.id = $3)
         AND r.fecha >= COALESCE($4::date, (now() AT TIME ZONE 'America/Santo_Domingo')::date)
         AND ($5::text IS NULL OR r.numero::text = $5 OR r.nombre ILIKE '%' || $5 || '%' OR r.telefono ILIKE '%' || $5 || '%' OR r.mesa ILIKE '%' || $5 || '%')
        ORDER BY r.fecha, r.hora NULLS LAST, r.numero LIMIT 300`, [empresaDe(req), sucursalesDe(req), sucursalId ?? null, desde ?? null, buscar || null])).rows;
  });
  app.post("/central/nocturno/reservas", async (req, rep) => {
    const b = z.object({
      fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), hora: z.string().regex(/^\d{2}:\d{2}$/).nullish(), mesa: z.string().trim().max(30).nullish(),
      nombre: z.string().trim().min(2, "Escriba el nombre de quien reserva").max(80), telefono: z.string().trim().max(30).nullish(), personas: z.coerce.number().int().min(1).max(200).default(2),
      deposito: z.string().regex(/^\d+(\.\d{1,2})?$/).default("0"), formaDeposito: z.enum(FORMAS).nullish(), consumoMinimo: z.string().regex(/^\d+(\.\d{1,2})?$/).nullish(),
      botella: z.string().trim().max(120).nullish(), notas: z.string().trim().max(300).nullish(), sucursalId: uuid.optional(),
      cajaId: uuid.nullish(), promotorId: uuid.nullish(), mesaId: uuid.nullish(),
    }).parse(req.body);
    if (Number(b.deposito) > 0 && !b.formaDeposito) throw new ErrorNegocio("Indique con qué se pagó el depósito");
    const suc = await sucursalValida(req, b.sucursalId);
    const id = uuidv7();
    const numero = await enTransaccion(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext('disco_reservas:' || $1))", [suc]);
      // El depósito se entrega como vale de crédito: al cobrar la mesa, el cajero lo usa como forma de pago. Vale hasta 7 días después de la fecha reservada.
      const deposito = new Decimal(b.deposito);
      // Mesa del plano del salón: una sola reserva pendiente por mesa y noche
      let mesaNombre = b.mesa ?? null;
      if (b.mesaId) {
        const m = (await c.query<{ nombre: string }>("SELECT nombre FROM mesas WHERE id = $1 AND sucursal_id = $2 AND activa", [b.mesaId, suc])).rows[0];
        if (!m) throw new ErrorNegocio("Esa mesa no está en el plano del salón", 404);
        const choque = (await c.query<{ nombre: string }>("SELECT nombre FROM disco_reservas WHERE mesa_id = $1 AND fecha = $2::date AND estado IN ('PENDIENTE','LLEGO') LIMIT 1", [b.mesaId, b.fecha])).rows[0];
        if (choque) throw new ErrorNegocio(`${m.nombre} ya está reservada esa noche para ${choque.nombre}`, 409);
        mesaNombre = m.nombre;
      }
      if (b.promotorId && !(await c.query("SELECT 1 FROM disco_promotores WHERE id = $1 AND empresa_id = $2 AND activo", [b.promotorId, empresaDe(req)])).rowCount) throw new ErrorNegocio("Promotor no encontrado", 404);
      if (deposito.gt(0) && b.formaDeposito === "EFECTIVO" && b.cajaId) await efectivoACaja(c, req, b.cajaId, deposito, `Depósito de reserva de ${b.nombre}`.slice(0, 200));
      const vale = deposito.gt(0)
        ? await emitirVale(c, { empresaId: empresaDe(req), sucursalId: suc, monto: deposito, ventaOrigenId: null, notaCreditoId: null, clienteId: null,
            venceEn: (await c.query<{ d: string }>("SELECT ($1::date + 7)::text AS d", [b.fecha])).rows[0].d })
        : null;
      const n = (await c.query<{ numero: string }>(
        `INSERT INTO disco_reservas (id, sucursal_id, numero, fecha, hora, mesa, nombre, telefono, personas, deposito, forma_deposito, consumo_minimo, botella, notas, creada_por, vale_codigo, promotor_id, mesa_id)
         VALUES ($1,$2,(SELECT COALESCE(MAX(numero),0)+1 FROM disco_reservas WHERE sucursal_id = $2),$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING numero::text`,
        [id, suc, b.fecha, b.hora ?? null, mesaNombre, b.nombre, b.telefono ?? null, b.personas, b.deposito, deposito.gt(0) ? b.formaDeposito : null, b.consumoMinimo ?? null, b.botella ?? null, b.notas ?? null, usuarioDe(req), vale?.codigo ?? null, b.promotorId ?? null])).rows[0].numero;
      return { n, vale: vale?.codigo ?? null };
    });
    rep.code(201);
    return { id, numero: numero.n, valeCodigo: numero.vale };
  });
  app.post("/central/nocturno/reservas/:id/estado", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const { estado } = z.object({ estado: z.enum(["LLEGO", "NO_LLEGO", "CANCELADA"]) }).parse(req.body);
    const r = await pool.query(
      `UPDATE disco_reservas r SET estado = $3::varchar FROM sucursales s
        WHERE r.id = $1 AND s.id = r.sucursal_id AND s.empresa_id = $2 AND ($4::uuid[] IS NULL OR s.id = ANY($4::uuid[])) AND r.estado = 'PENDIENTE'`,
      [id, empresaDe(req), estado, sucursalesDe(req)]);
    if (!r.rowCount) throw new ErrorNegocio("Esa reserva ya no está pendiente", 404);
    return { ok: true };
  });
}
