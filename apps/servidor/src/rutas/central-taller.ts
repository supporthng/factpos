import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Decimal } from "decimal.js";
import type { PoolClient } from "pg";
import { uuidv7, tieneModulo, puedePasarEtapa, repartirSeguro, TRABAJOS_BASICOS_TALLER, nombreEtapa } from "@factpos/compartido";
import { pool, enTransaccion, ErrorNegocio } from "../db.js";
import { sucursalesDe } from "../sesion.js";
import { almacenDe, crearAjuste } from "./central-inventario.js";
import { ProductoSchema, guardar } from "./central-productos.js";

/**
 * Taller de pintura y desabolladura (módulo TALLER · edición FactPOS Autopaint): recepción del vehículo con fotos, cotización por
 * pieza, aprobación del cliente o de la aseguradora, etapas del trabajo (desabolladura → preparación → pintura → pulido), materiales
 * que se gastan (salen del inventario y dan la ganancia de la orden), comisión de cada técnico y cobro con una factura normal.
 * Si paga una aseguradora, al cliente se le factura el deducible y a la aseguradora el resto (repartido entre las partidas).
 * Pide el permiso «admin.taller» y que la empresa tenga el módulo encendido (Datos de la empresa).
 */
const uuid = z.string().uuid();
const dinero = z.coerce.number().min(0).max(99999999);
const placaDe = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const empresaDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-empresa-id"]);
const usuarioDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-usuario-id"]);

export interface PartidaTaller { id: string; pieza: string; trabajoId: string; trabajo: string; descripcion: string | null; presentacionId: string; precio: string; tecnicoId: string | null }
type Para = "CLIENTE" | "SEGURO";

/** Líneas de la factura de una orden: sin seguro, todas las partidas al cliente; con seguro, el deducible al cliente y el resto a la aseguradora */
export async function lineasFacturaTaller(c: Pick<PoolClient, "query">, empresaId: string, ordenId: string, para: Para) {
  const o = (await c.query<{ numero: string; placa: string; partidas: PartidaTaller[]; aseguradora_id: string | null; deducible: string; etapa: string }>(
    `SELECT o.numero::text, o.placa, o.partidas, o.aseguradora_id, o.deducible::text, o.etapa FROM taller_ordenes o JOIN sucursales s ON s.id = o.sucursal_id
      WHERE o.id = $1 AND s.empresa_id = $2`, [ordenId, empresaId])).rows[0];
  if (!o) throw new ErrorNegocio("Orden de taller no encontrada", 404);
  const precios = o.partidas.map((p) => Number(p.precio));
  if (!o.aseguradora_id) {
    if (para === "SEGURO") throw new ErrorNegocio("Esta orden no tiene aseguradora");
    return { orden: o, lineas: o.partidas.map((p) => ({ presentacionId: p.presentacionId, nombre: `${p.trabajo} · ${p.pieza}`, precio: new Decimal(p.precio).toFixed(2) })) };
  }
  if (para === "CLIENTE") {
    if (!(Number(o.deducible) > 0)) return { orden: o, lineas: [] };
    const d = (await c.query<{ presentacion_id: string; nombre: string }>(
      "SELECT presentacion_id, nombre FROM taller_trabajos WHERE empresa_id = $1 AND clase = 'DEDUCIBLE' AND activo ORDER BY orden LIMIT 1", [empresaId])).rows[0];
    if (!d) throw new ErrorNegocio("Falta el servicio del deducible: créelo en Taller › Configuración");
    return { orden: o, lineas: [{ presentacionId: d.presentacion_id, nombre: `${d.nombre} · reclamo`, precio: new Decimal(o.deducible).toFixed(2) }] };
  }
  const partes = repartirSeguro(precios, Number(o.deducible));
  return { orden: o, lineas: o.partidas.map((p, i) => ({ presentacionId: p.presentacionId, nombre: `${p.trabajo} · ${p.pieza}`, precio: partes[i].toFixed(2) })).filter((l) => Number(l.precio) > 0) };
}

/**
 * ¿Los precios libres de esta factura son exactamente los de la orden de taller? Así quien factura en el taller no necesita el
 * permiso de precio libre: el precio lo puso la cotización aprobada. Devuelve el motivo para la auditoría, o null si no cuadra.
 */
export async function preciosDeTallerAutorizados(empresaId: string, ordenId: string | undefined, items: { presentacionId: string; cantidad: string; precioLibre?: string }[]) {
  if (!ordenId) return null;
  const libres = items.filter((i) => i.precioLibre);
  if (!libres.length) return null;
  const etapa = (await pool.query<{ etapa: string }>("SELECT o.etapa FROM taller_ordenes o JOIN sucursales s ON s.id = o.sucursal_id WHERE o.id = $1 AND s.empresa_id = $2", [ordenId, empresaId])).rows[0]?.etapa;
  if (!etapa || ["RECIBIDO", "COTIZADO", "CANCELADO", "ENTREGADO"].includes(etapa)) return null;
  const clave = (x: { presentacionId: string; precio: string }) => `${x.presentacionId}:${new Decimal(x.precio).toFixed(2)}`;
  const pedido = libres.map((i) => (Number(i.cantidad) === 1 ? clave({ presentacionId: i.presentacionId, precio: i.precioLibre! }) : "x")).sort().join("|");
  for (const para of ["CLIENTE", "SEGURO"] as const) {
    try {
      const { orden, lineas } = await lineasFacturaTaller(pool, empresaId, ordenId, para);
      if (lineas.map(clave).sort().join("|") === pedido) return `Cotización de taller #${orden.numero} · ${orden.placa}`;
    } catch { /* esa factura no aplica a la orden */ }
  }
  return null;
}

export async function rutasCentralTaller(app: FastifyInstance) {
  // Sin el módulo encendido, nada de esto responde
  app.addHook("preHandler", async (req) => {
    if (!req.url.startsWith("/central/taller")) return;
    const r = (await pool.query<{ t: string; m: string[] }>("SELECT tipo_negocio AS t, modulos_extra AS m FROM empresas WHERE id = $1", [empresaDe(req)])).rows[0];
    if (!r || !tieneModulo("TALLER", r.t, r.m)) throw new ErrorNegocio("El taller de pintura y desabolladura no está activado: se enciende en Datos de la empresa", 409);
  });

  const sucursalValida = async (req: { headers: Record<string, unknown> }, sucursalId: string | undefined) => {
    const r = await pool.query<{ id: string }>(
      `SELECT id FROM sucursales WHERE empresa_id = $1 AND activo AND ($2::uuid IS NULL OR id = $2) AND ($3::uuid[] IS NULL OR id = ANY($3::uuid[]))
        ORDER BY tipo = 'ALMACEN', codigo LIMIT 1`, [empresaDe(req), sucursalId ?? null, sucursalesDe(req)]);
    if (!r.rows[0]) throw new ErrorNegocio("Sucursal no válida");
    return r.rows[0].id;
  };
  const duplicado = (e: unknown, msj: string) => { if ((e as { code?: string }).code === "23505") throw new ErrorNegocio(msj); throw e; };

  // ------------------------------------------------------------------------------------------------ Configuración
  app.get("/central/taller/config", async (req) => {
    const e = empresaDe(req);
    const [trabajos, tecnicos, aseguradoras] = await Promise.all([
      pool.query(`SELECT t.id, t.nombre, t.clase, t.presentacion_id AS "presentacionId", t.comision_pct::text AS "comisionPct", t.activo
                    FROM taller_trabajos t WHERE t.empresa_id = $1 ORDER BY t.activo DESC, t.orden, t.nombre`, [e]),
      pool.query("SELECT id, nombre, oficio, telefono, activo FROM taller_tecnicos WHERE empresa_id = $1 ORDER BY activo DESC, nombre", [e]),
      pool.query(`SELECT a.id, a.nombre, a.telefono, a.contacto, a.activo, a.cliente_id AS "clienteId", c.nombre AS cliente, c.documento
                    FROM taller_aseguradoras a LEFT JOIN clientes c ON c.id = a.cliente_id WHERE a.empresa_id = $1 ORDER BY a.activo DESC, a.nombre`, [e]),
    ]);
    return { trabajos: trabajos.rows, tecnicos: tecnicos.rows, aseguradoras: aseguradoras.rows };
  });

  /** Crea el servicio del catálogo de un trabajo (precio 0: el precio lo pone cada cotización) */
  const crearServicio = async (c: PoolClient, empresaId: string, usuarioId: string, nombre: string) => {
    const itbis = (await c.query<{ id: string }>("SELECT id FROM impuestos WHERE empresa_id = $1 AND tipo = 'ITBIS' AND activo ORDER BY tasa DESC LIMIT 1", [empresaId])).rows[0];
    if (!itbis) throw new ErrorNegocio("No hay ITBIS configurado en Impuestos");
    const id = uuidv7();
    const sku = "TLL" + id.replace(/-/g, "").slice(-7).toUpperCase();
    const p = ProductoSchema.parse({ sku, nombre: `Taller · ${nombre}`, tipo: "SERVICIO", impuestoId: itbis.id, precioIncluyeItbis: true, presentaciones: [{ nombre: "Unidad", factor: "1" }] });
    await guardar(c, empresaId, usuarioId, id, p, true);
    return (await c.query<{ id: string }>("SELECT id FROM presentaciones WHERE producto_id = $1 ORDER BY factor LIMIT 1", [id])).rows[0].id;
  };
  /** Primera vez: crea los trabajos básicos (desabolladura, pintura, pulido, cambio de pieza, mano de obra y el deducible) */
  app.post("/central/taller/trabajos/basicos", async (req) => {
    const e = empresaDe(req);
    return await enTransaccion(async (c) => {
      const ya = new Set((await c.query<{ nombre: string }>("SELECT nombre FROM taller_trabajos WHERE empresa_id = $1", [e])).rows.map((r) => r.nombre));
      let creados = 0;
      for (const [i, t] of TRABAJOS_BASICOS_TALLER.entries()) {
        if (ya.has(t.nombre)) continue;
        const pres = await crearServicio(c, e, usuarioDe(req), t.nombre);
        await c.query("INSERT INTO taller_trabajos (id, empresa_id, nombre, clase, presentacion_id, orden) VALUES ($1,$2,$3,$4,$5,$6)", [uuidv7(), e, t.nombre, t.clase, pres, i]);
        creados++;
      }
      return { creados };
    });
  });
  const Trabajo = z.object({ nombre: z.string().trim().min(2, "Escriba el nombre del trabajo").max(60), clase: z.enum(["TRABAJO", "DEDUCIBLE"]).default("TRABAJO"), comisionPct: z.coerce.number().min(0).max(100).default(0), activo: z.boolean().default(true) });
  app.post("/central/taller/trabajos", async (req, rep) => {
    const b = Trabajo.parse(req.body);
    const e = empresaDe(req);
    const id = uuidv7();
    await enTransaccion(async (c) => {
      const pres = await crearServicio(c, e, usuarioDe(req), b.nombre);
      try {
        await c.query("INSERT INTO taller_trabajos (id, empresa_id, nombre, clase, presentacion_id, comision_pct, activo, orden) VALUES ($1,$2,$3,$4,$5,$6,$7,(SELECT COALESCE(MAX(orden),0)+1 FROM taller_trabajos WHERE empresa_id = $2))",
          [id, e, b.nombre, b.clase, pres, new Decimal(b.comisionPct).toFixed(2), b.activo]);
      } catch (x) { duplicado(x, "Ya existe un trabajo con ese nombre"); }
    });
    rep.code(201);
    return { id };
  });
  app.put("/central/taller/trabajos/:id", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = Trabajo.parse(req.body);
    let r;
    try { r = await pool.query("UPDATE taller_trabajos SET nombre = $3, clase = $4, comision_pct = $5, activo = $6 WHERE id = $1 AND empresa_id = $2", [id, empresaDe(req), b.nombre, b.clase, new Decimal(b.comisionPct).toFixed(2), b.activo]); }
    catch (x) { duplicado(x, "Ya existe un trabajo con ese nombre"); }
    if (!r?.rowCount) throw new ErrorNegocio("Trabajo no encontrado", 404);
    return { ok: true };
  });

  const Tecnico = z.object({ nombre: z.string().trim().min(2, "Escriba el nombre").max(80), oficio: z.string().trim().max(40).nullish(), telefono: z.string().trim().max(30).nullish(), activo: z.boolean().default(true) });
  app.post("/central/taller/tecnicos", async (req, rep) => {
    const b = Tecnico.parse(req.body);
    const id = uuidv7();
    try { await pool.query("INSERT INTO taller_tecnicos (id, empresa_id, nombre, oficio, telefono, activo) VALUES ($1,$2,$3,$4,$5,$6)", [id, empresaDe(req), b.nombre, b.oficio ?? null, b.telefono ?? null, b.activo]); }
    catch (x) { duplicado(x, "Ya hay un técnico con ese nombre"); }
    rep.code(201);
    return { id };
  });
  app.put("/central/taller/tecnicos/:id", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = Tecnico.parse(req.body);
    let r;
    try { r = await pool.query("UPDATE taller_tecnicos SET nombre = $3, oficio = $4, telefono = $5, activo = $6 WHERE id = $1 AND empresa_id = $2", [id, empresaDe(req), b.nombre, b.oficio ?? null, b.telefono ?? null, b.activo]); }
    catch (x) { duplicado(x, "Ya hay un técnico con ese nombre"); }
    if (!r?.rowCount) throw new ErrorNegocio("Técnico no encontrado", 404);
    return { ok: true };
  });

  const Aseguradora = z.object({ nombre: z.string().trim().min(2, "Escriba el nombre de la aseguradora").max(80), clienteId: uuid.nullish(), telefono: z.string().trim().max(30).nullish(), contacto: z.string().trim().max(80).nullish(), activo: z.boolean().default(true) });
  const validarCliente = async (empresaId: string, clienteId: string | null | undefined) => {
    if (clienteId && !(await pool.query("SELECT 1 FROM clientes WHERE id = $1 AND empresa_id = $2", [clienteId, empresaId])).rowCount) throw new ErrorNegocio("Cliente no encontrado", 404);
  };
  app.post("/central/taller/aseguradoras", async (req, rep) => {
    const b = Aseguradora.parse(req.body);
    await validarCliente(empresaDe(req), b.clienteId);
    const id = uuidv7();
    try { await pool.query("INSERT INTO taller_aseguradoras (id, empresa_id, nombre, cliente_id, telefono, contacto, activo) VALUES ($1,$2,$3,$4,$5,$6,$7)", [id, empresaDe(req), b.nombre, b.clienteId ?? null, b.telefono ?? null, b.contacto ?? null, b.activo]); }
    catch (x) { duplicado(x, "Ya hay una aseguradora con ese nombre"); }
    rep.code(201);
    return { id };
  });
  app.put("/central/taller/aseguradoras/:id", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = Aseguradora.parse(req.body);
    await validarCliente(empresaDe(req), b.clienteId);
    let r;
    try { r = await pool.query("UPDATE taller_aseguradoras SET nombre = $3, cliente_id = $4, telefono = $5, contacto = $6, activo = $7 WHERE id = $1 AND empresa_id = $2", [id, empresaDe(req), b.nombre, b.clienteId ?? null, b.telefono ?? null, b.contacto ?? null, b.activo]); }
    catch (x) { duplicado(x, "Ya hay una aseguradora con ese nombre"); }
    if (!r?.rowCount) throw new ErrorNegocio("Aseguradora no encontrada", 404);
    return { ok: true };
  });

  // ------------------------------------------------------------------------------------------------ Vehículos (la misma ficha del lavado)
  app.get("/central/taller/vehiculos", async (req) => {
    const { q } = z.object({ q: z.string().trim().max(60).optional() }).parse(req.query);
    return (await pool.query(
      `SELECT v.id, v.placa, v.marca, v.modelo, v.color, v.cliente_id AS "clienteId", c.nombre AS cliente, c.telefono,
              (SELECT COUNT(*) FROM taller_ordenes o WHERE o.vehiculo_id = v.id AND o.etapa = 'ENTREGADO')::int AS trabajos
         FROM lavado_vehiculos v LEFT JOIN clientes c ON c.id = v.cliente_id
        WHERE v.empresa_id = $1 AND ($2::text IS NULL OR v.placa LIKE $3 OR v.marca ILIKE $4 OR v.modelo ILIKE $4 OR c.nombre ILIKE $4)
        ORDER BY v.placa LIMIT 30`, [empresaDe(req), q || null, `%${placaDe(q ?? "")}%`, `%${q ?? ""}%`])).rows;
  });
  app.post("/central/taller/vehiculos", async (req, rep) => {
    const b = z.object({
      placa: z.string().trim().min(3, "Escriba la placa").max(14), marca: z.string().trim().max(40).nullish(), modelo: z.string().trim().max(40).nullish(),
      color: z.string().trim().max(30).nullish(), clienteId: uuid.nullish(),
    }).parse(req.body);
    const placa = placaDe(b.placa);
    if (placa.length < 3) throw new ErrorNegocio("La placa no es válida");
    await validarCliente(empresaDe(req), b.clienteId);
    const r = await pool.query<{ id: string; nuevo: boolean }>(
      `INSERT INTO lavado_vehiculos (id, empresa_id, cliente_id, placa, marca, modelo, color) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (empresa_id, placa) DO UPDATE SET cliente_id = COALESCE(EXCLUDED.cliente_id, lavado_vehiculos.cliente_id), marca = COALESCE(EXCLUDED.marca, lavado_vehiculos.marca),
         modelo = COALESCE(EXCLUDED.modelo, lavado_vehiculos.modelo), color = COALESCE(EXCLUDED.color, lavado_vehiculos.color)
       RETURNING id, (xmax = 0) AS nuevo`, [uuidv7(), empresaDe(req), b.clienteId ?? null, placa, b.marca ?? null, b.modelo ?? null, b.color ?? null]);
    rep.code(r.rows[0].nuevo ? 201 : 200);
    return { id: r.rows[0].id, placa };
  });

  // ------------------------------------------------------------------------------------------------ Órdenes
  const SQL_ORDEN = `
    SELECT o.id, o.numero::text, o.etapa, o.placa, o.vehiculo, o.telefono, o.kilometraje, o.combustible, o.danos, o.notas, o.partidas,
           o.aseguradora_id AS "aseguradoraId", a.nombre AS aseguradora, o.reclamo, o.deducible::text, o.promesa::text, o.aprobada_por AS "aprobadaPor",
           o.tecnico_id AS "tecnicoId", t.nombre AS tecnico, o.sucursal_id AS "sucursalId", o.venta_id AS "ventaId", o.venta_seguro_id AS "ventaSeguroId",
           o.cliente_id AS "clienteId", c.nombre AS cliente,
           CASE WHEN c.id IS NULL THEN NULL ELSE jsonb_build_object('id', c.id, 'nombre', c.nombre, 'documento', c.documento, 'tipoDocumento', c.tipo_documento, 'telefono', c.telefono, 'correo', c.correo) END AS "clienteDatos",
           CASE WHEN ca.id IS NULL THEN NULL ELSE jsonb_build_object('id', ca.id, 'nombre', ca.nombre, 'documento', ca.documento, 'tipoDocumento', ca.tipo_documento, 'telefono', ca.telefono, 'correo', ca.correo) END AS "aseguradoraDatos",
           o.recibido_en AS "recibidoEn", o.cotizado_en AS "cotizadoEn", o.aprobado_en AS "aprobadoEn", o.listo_en AS "listoEn", o.entregado_en AS "entregadoEn",
           (SELECT COALESCE(SUM(m.cantidad * m.costo), 0)::numeric(14,2)::text FROM taller_materiales m WHERE m.orden_id = o.id) AS materiales,
           (SELECT COUNT(*)::int FROM taller_fotos f WHERE f.orden_id = o.id) AS fotos
      FROM taller_ordenes o JOIN sucursales s ON s.id = o.sucursal_id LEFT JOIN clientes c ON c.id = o.cliente_id
      LEFT JOIN taller_aseguradoras a ON a.id = o.aseguradora_id LEFT JOIN clientes ca ON ca.id = a.cliente_id LEFT JOIN taller_tecnicos t ON t.id = o.tecnico_id`;
  app.get("/central/taller/ordenes", async (req) => {
    const { vista, sucursalId, q } = z.object({ vista: z.enum(["ACTIVAS", "ENTREGADAS", "TODAS"]).default("ACTIVAS"), sucursalId: uuid.optional(), q: z.string().trim().max(40).optional() }).parse(req.query);
    return (await pool.query(
      `${SQL_ORDEN} WHERE s.empresa_id = $1 AND ($2::uuid[] IS NULL OR s.id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR s.id = $3)
         AND (CASE $4 WHEN 'ACTIVAS' THEN o.etapa NOT IN ('ENTREGADO','CANCELADO') WHEN 'ENTREGADAS' THEN o.etapa = 'ENTREGADO' ELSE TRUE END)
         AND ($5::text IS NULL OR o.placa LIKE $6 OR c.nombre ILIKE $7 OR o.numero::text = $5)
        ORDER BY o.recibido_en DESC LIMIT 300`, [empresaDe(req), sucursalesDe(req), sucursalId ?? null, vista, q || null, `%${placaDe(q ?? "")}%`, `%${q ?? ""}%`])).rows;
  });
  app.get("/central/taller/ordenes/:id", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const o = (await pool.query(`${SQL_ORDEN} WHERE o.id = $1 AND s.empresa_id = $2`, [id, empresaDe(req)])).rows[0];
    if (!o) throw new ErrorNegocio("Orden no encontrada", 404);
    const [mat, com] = await Promise.all([
      pool.query(`SELECT m.id, m.producto_id AS "productoId", p.nombre AS producto, m.cantidad::text, m.costo::text, m.creado_en AS "creadoEn"
                    FROM taller_materiales m JOIN productos p ON p.id = m.producto_id WHERE m.orden_id = $1 ORDER BY m.creado_en`, [id]),
      pool.query(`SELECT k.tecnico_id AS "tecnicoId", t.nombre AS tecnico, k.monto::text, k.pagada_en AS "pagadaEn" FROM taller_comisiones k JOIN taller_tecnicos t ON t.id = k.tecnico_id WHERE k.orden_id = $1`, [id]),
    ]);
    return { ...o, listaMateriales: mat.rows, comisiones: com.rows };
  });

  const Datos = z.object({
    telefono: z.string().trim().max(30).nullish(), kilometraje: z.coerce.number().int().min(0).max(9999999).nullish(),
    combustible: z.enum(["VACIO", "1/4", "1/2", "3/4", "LLENO"]).nullish(), danos: z.string().trim().max(1000).nullish(),
    aseguradoraId: uuid.nullish(), reclamo: z.string().trim().max(40).nullish(), deducible: dinero.default(0),
    promesa: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(), tecnicoId: uuid.nullish(), notas: z.string().trim().max(1000).nullish(),
  });
  const validarDatos = async (c: Pick<PoolClient, "query">, empresaId: string, b: z.infer<typeof Datos>) => {
    if (b.aseguradoraId && !(await c.query("SELECT 1 FROM taller_aseguradoras WHERE id = $1 AND empresa_id = $2 AND activo", [b.aseguradoraId, empresaId])).rowCount) throw new ErrorNegocio("Aseguradora no válida");
    if (b.tecnicoId && !(await c.query("SELECT 1 FROM taller_tecnicos WHERE id = $1 AND empresa_id = $2 AND activo", [b.tecnicoId, empresaId])).rowCount) throw new ErrorNegocio("Técnico no válido");
    if (!b.aseguradoraId && b.deducible > 0) throw new ErrorNegocio("El deducible solo aplica cuando paga una aseguradora");
  };
  /** Recibir el vehículo: abre la orden en RECIBIDO */
  app.post("/central/taller/ordenes", async (req, rep) => {
    const b = Datos.extend({ vehiculoId: uuid, sucursalId: uuid.optional() }).parse(req.body);
    const empresaId = empresaDe(req);
    const sucursalId = await sucursalValida(req, b.sucursalId);
    const out = await enTransaccion(async (c) => {
      const v = (await c.query<{ placa: string; marca: string | null; modelo: string | null; color: string | null; cliente_id: string | null; telefono: string | null }>(
        `SELECT v.placa, v.marca, v.modelo, v.color, v.cliente_id, cl.telefono FROM lavado_vehiculos v LEFT JOIN clientes cl ON cl.id = v.cliente_id WHERE v.id = $1 AND v.empresa_id = $2`,
        [b.vehiculoId, empresaId])).rows[0];
      if (!v) throw new ErrorNegocio("Vehículo no encontrado", 404);
      if ((await c.query("SELECT 1 FROM taller_ordenes WHERE vehiculo_id = $1 AND etapa NOT IN ('ENTREGADO','CANCELADO')", [b.vehiculoId])).rowCount)
        throw new ErrorNegocio(`El vehículo ${v.placa} ya tiene una orden abierta en el taller`);
      await validarDatos(c, empresaId, b);
      await c.query("SELECT pg_advisory_xact_lock(hashtext('taller:' || $1))", [sucursalId]);
      const id = uuidv7();
      const numero = (await c.query<{ numero: string }>(
        `INSERT INTO taller_ordenes (id, sucursal_id, numero, vehiculo_id, cliente_id, placa, vehiculo, telefono, kilometraje, combustible, danos, aseguradora_id, reclamo, deducible, promesa, tecnico_id, notas, creada_por)
         VALUES ($1,$2,(SELECT COALESCE(MAX(numero),0)+1 FROM taller_ordenes WHERE sucursal_id = $2),$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING numero::text`,
        [id, sucursalId, b.vehiculoId, v.cliente_id, v.placa, [v.marca, v.modelo].filter(Boolean).join(" ") + (v.color ? ` · ${v.color}` : ""), b.telefono ?? v.telefono ?? null,
         b.kilometraje ?? null, b.combustible ?? null, b.danos ?? null, b.aseguradoraId ?? null, b.reclamo ?? null, new Decimal(b.deducible).toFixed(2), b.promesa ?? null,
         b.tecnicoId ?? null, b.notas ?? null, usuarioDe(req)])).rows[0].numero;
      return { id, numero };
    });
    rep.code(201);
    return out;
  });

  const cargar = async (c: PoolClient, id: string, empresaId: string) => {
    const o = (await c.query(
      `SELECT o.id, o.etapa, o.numero::text, o.placa, o.sucursal_id, o.tecnico_id, o.partidas, o.aseguradora_id, o.deducible::text
         FROM taller_ordenes o JOIN sucursales s ON s.id = o.sucursal_id WHERE o.id = $1 AND s.empresa_id = $2 FOR UPDATE OF o`, [id, empresaId])).rows[0];
    if (!o) throw new ErrorNegocio("Orden no encontrada", 404);
    return o as { id: string; etapa: string; numero: string; placa: string; sucursal_id: string; tecnico_id: string | null; partidas: PartidaTaller[]; aseguradora_id: string | null; deducible: string };
  };
  const abierta = (etapa: string) => { if (etapa === "ENTREGADO" || etapa === "CANCELADO") throw new ErrorNegocio("La orden ya está cerrada"); };

  app.put("/central/taller/ordenes/:id", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = Datos.parse(req.body);
    await enTransaccion(async (c) => {
      const o = await cargar(c, id, empresaDe(req));
      abierta(o.etapa);
      await validarDatos(c, empresaDe(req), b);
      await c.query(
        `UPDATE taller_ordenes SET telefono = $2, kilometraje = $3, combustible = $4, danos = $5, aseguradora_id = $6, reclamo = $7, deducible = $8, promesa = $9, tecnico_id = $10, notas = $11 WHERE id = $1`,
        [id, b.telefono ?? null, b.kilometraje ?? null, b.combustible ?? null, b.danos ?? null, b.aseguradoraId ?? null, b.reclamo ?? null, new Decimal(b.deducible).toFixed(2), b.promesa ?? null, b.tecnicoId ?? null, b.notas ?? null]);
    });
    return { ok: true };
  });

  /** La cotización: pieza, trabajo y precio de cada partida. Se puede ajustar hasta que la orden esté lista (suplementos). */
  app.put("/central/taller/ordenes/:id/partidas", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const { partidas } = z.object({
      partidas: z.array(z.object({
        id: uuid.optional(), pieza: z.string().trim().min(2, "Escriba la pieza").max(60), trabajoId: uuid, descripcion: z.string().trim().max(200).nullish(),
        precio: z.coerce.number().positive("Cada partida necesita su precio").max(9999999), tecnicoId: uuid.nullish(),
      })).max(60),
    }).parse(req.body);
    const e = empresaDe(req);
    await enTransaccion(async (c) => {
      const o = await cargar(c, id, e);
      if (["LISTO", "ENTREGADO", "CANCELADO"].includes(o.etapa)) throw new ErrorNegocio("La cotización ya no se puede cambiar en esta etapa");
      const trab = (await c.query<{ id: string; nombre: string; presentacion_id: string }>("SELECT id, nombre, presentacion_id FROM taller_trabajos WHERE empresa_id = $1 AND clase = 'TRABAJO' AND id = ANY($2::uuid[])",
        [e, partidas.map((p) => p.trabajoId)])).rows;
      const tecs = new Set((await c.query<{ id: string }>("SELECT id FROM taller_tecnicos WHERE empresa_id = $1", [e])).rows.map((r) => r.id));
      const lista: PartidaTaller[] = partidas.map((p) => {
        const t = trab.find((x) => x.id === p.trabajoId);
        if (!t) throw new ErrorNegocio("Uno de los trabajos no existe");
        if (p.tecnicoId && !tecs.has(p.tecnicoId)) throw new ErrorNegocio("Técnico no válido");
        return { id: p.id ?? uuidv7(), pieza: p.pieza, trabajoId: t.id, trabajo: t.nombre, descripcion: p.descripcion ?? null, presentacionId: t.presentacion_id, precio: new Decimal(p.precio).toFixed(2), tecnicoId: p.tecnicoId ?? null };
      });
      await c.query("UPDATE taller_ordenes SET partidas = $2::jsonb WHERE id = $1", [id, JSON.stringify(lista)]);
    });
    return { ok: true };
  });

  /** Mueve la orden de etapa. Al quedar LISTO se acumula la comisión de cada técnico (por las partidas que hizo). */
  app.post("/central/taller/ordenes/:id/etapa", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = z.object({ etapa: z.enum(["COTIZADO", "APROBADO", "DESABOLLADURA", "PREPARACION", "PINTURA", "PULIDO", "LISTO", "CANCELADO"]), aprobadaPor: z.string().trim().max(80).nullish() }).parse(req.body);
    const e = empresaDe(req);
    await enTransaccion(async (c) => {
      const o = await cargar(c, id, e);
      if (!puedePasarEtapa(o.etapa, b.etapa)) throw new ErrorNegocio(`No se puede pasar de ${nombreEtapa(o.etapa).toLowerCase()} a ${nombreEtapa(b.etapa).toLowerCase()}`);
      if (b.etapa === "COTIZADO" && !o.partidas.length) throw new ErrorNegocio("Agregue al menos una partida a la cotización");
      if (b.etapa === "APROBADO" && !b.aprobadaPor) throw new ErrorNegocio("Anote quién aprobó la cotización (el cliente o el ajustador de la aseguradora)");
      const sello: Record<string, string> = { COTIZADO: "cotizado_en", APROBADO: "aprobado_en", LISTO: "listo_en" };
      await c.query(`UPDATE taller_ordenes SET etapa = $2${sello[b.etapa] ? `, ${sello[b.etapa]} = now()` : ""}${b.etapa === "APROBADO" ? ", aprobada_por = $3" : ""} WHERE id = $1`,
        b.etapa === "APROBADO" ? [id, b.etapa, b.aprobadaPor] : [id, b.etapa]);
      // Comisiones: se rehacen al quedar listo (si volvió atrás y se cambió algo) y se retiran al cancelar, salvo las ya pagadas
      if (b.etapa === "LISTO" || b.etapa === "CANCELADO") await c.query("DELETE FROM taller_comisiones WHERE orden_id = $1 AND pagada_en IS NULL", [id]);
      if (b.etapa === "LISTO") {
        const pct = new Map((await c.query<{ id: string; comision_pct: string }>("SELECT id, comision_pct::text FROM taller_trabajos WHERE empresa_id = $1", [e])).rows.map((r) => [r.id, new Decimal(r.comision_pct)]));
        const por = new Map<string, Decimal>();
        for (const p of o.partidas) {
          const tec = p.tecnicoId ?? o.tecnico_id;
          const m = new Decimal(p.precio).mul(pct.get(p.trabajoId) ?? 0).div(100);
          if (tec && m.gt(0)) por.set(tec, (por.get(tec) ?? new Decimal(0)).plus(m));
        }
        for (const [tec, monto] of por)
          await c.query("INSERT INTO taller_comisiones (id, orden_id, tecnico_id, monto) VALUES ($1,$2,$3,$4) ON CONFLICT (orden_id, tecnico_id) DO NOTHING", [uuidv7(), id, tec, monto.toFixed(2)]);
      }
    });
    return { ok: true };
  });

  // ------------------------------------------------------------------------------------------------ Fotos
  app.get("/central/taller/ordenes/:id/fotos", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    return (await pool.query(
      `SELECT f.id, f.momento, f.nota, f.imagen, f.creada_en AS "creadaEn" FROM taller_fotos f JOIN taller_ordenes o ON o.id = f.orden_id JOIN sucursales s ON s.id = o.sucursal_id
        WHERE f.orden_id = $1 AND s.empresa_id = $2 ORDER BY f.creada_en`, [id, empresaDe(req)])).rows;
  });
  app.post("/central/taller/ordenes/:id/fotos", async (req, rep) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = z.object({ momento: z.enum(["RECIBIDO", "PROCESO", "ENTREGA"]).default("RECIBIDO"), nota: z.string().trim().max(120).nullish(),
      imagen: z.string().regex(/^data:image\/(jpeg|png|webp);base64,/, "Imagen no válida").max(400000, "La foto es muy pesada") }).parse(req.body);
    const fid = uuidv7();
    await enTransaccion(async (c) => {
      await cargar(c, id, empresaDe(req));
      if (((await c.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM taller_fotos WHERE orden_id = $1", [id])).rows[0].n) >= 40) throw new ErrorNegocio("La orden ya tiene 40 fotos");
      await c.query("INSERT INTO taller_fotos (id, orden_id, momento, nota, imagen) VALUES ($1,$2,$3,$4,$5)", [fid, id, b.momento, b.nota ?? null, b.imagen]);
    });
    rep.code(201);
    return { id: fid };
  });
  app.delete("/central/taller/ordenes/:id/fotos/:fotoId", async (req) => {
    const { id, fotoId } = z.object({ id: uuid, fotoId: uuid }).parse(req.params);
    const r = await pool.query(
      "DELETE FROM taller_fotos f USING taller_ordenes o, sucursales s WHERE f.id = $1 AND f.orden_id = $2 AND o.id = f.orden_id AND s.id = o.sucursal_id AND s.empresa_id = $3",
      [fotoId, id, empresaDe(req)]);
    if (!r.rowCount) throw new ErrorNegocio("Foto no encontrada", 404);
    return { ok: true };
  });

  // ------------------------------------------------------------------------------------------------ Materiales (pintura, masilla, lija…)
  app.post("/central/taller/ordenes/:id/materiales", async (req, rep) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = z.object({ productoId: uuid, cantidad: z.coerce.number().positive("Escriba la cantidad").max(99999) }).parse(req.body);
    const e = empresaDe(req);
    const mid = uuidv7();
    await enTransaccion(async (c) => {
      const o = await cargar(c, id, e);
      abierta(o.etapa);
      const p = (await c.query<{ nombre: string; costo: string }>("SELECT nombre, COALESCE(costo_promedio, 0)::text AS costo FROM productos WHERE id = $1 AND empresa_id = $2 AND controla_stock", [b.productoId, e])).rows[0];
      if (!p) throw new ErrorNegocio("El material debe ser un producto del inventario (no un servicio)");
      const aj = await crearAjuste(c, {
        sucursalId: o.sucursal_id, almacenId: await almacenDe(c, o.sucursal_id), usuarioId: usuarioDe(req), motivo: `Taller #${o.numero} · ${o.placa}`, origen: "MANUAL",
        lineas: [{ productoId: b.productoId, tipo: "CONSUMO_INTERNO" as const, cantidad: new Decimal(b.cantidad).neg(), nota: `Taller #${o.numero}` }],
      });
      await c.query("INSERT INTO taller_materiales (id, orden_id, producto_id, cantidad, costo, ajuste_id, creado_por) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [mid, id, b.productoId, new Decimal(b.cantidad).toFixed(3), new Decimal(p.costo).toFixed(4), aj.id, usuarioDe(req)]);
    });
    rep.code(201);
    return { id: mid };
  });

  // ------------------------------------------------------------------------------------------------ Cobro
  /** Lo que lleva la factura (al cliente o a la aseguradora): la pantalla de Nueva factura la arma con estos precios */
  app.get("/central/taller/ordenes/:id/factura", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const { para } = z.object({ para: z.enum(["CLIENTE", "SEGURO"]) }).parse(req.query);
    const { orden, lineas } = await lineasFacturaTaller(pool, empresaDe(req), id, para);
    if (!["LISTO", "PULIDO", "PINTURA", "PREPARACION", "DESABOLLADURA", "APROBADO"].includes(orden.etapa)) throw new ErrorNegocio("Solo se factura una orden aprobada");
    return { lineas, notas: `Taller #${orden.numero} · ${orden.placa}` };
  });
  /** La factura se emitió: se enlaza a la orden; con todo facturado (y la orden lista) queda ENTREGADA */
  app.post("/central/taller/ordenes/:id/factura", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = z.object({ ventaId: uuid, para: z.enum(["CLIENTE", "SEGURO"]) }).parse(req.body);
    const e = empresaDe(req);
    return await enTransaccion(async (c) => {
      const o = await cargar(c, id, e);
      abierta(o.etapa);
      if (!(await c.query("SELECT 1 FROM ventas v JOIN sucursales s ON s.id = v.sucursal_id WHERE v.id = $1 AND s.empresa_id = $2", [b.ventaId, e])).rowCount) throw new ErrorNegocio("Factura no encontrada", 404);
      const r = (await c.query<{ venta_id: string | null; venta_seguro_id: string | null; etapa: string }>(
        `UPDATE taller_ordenes SET ${b.para === "SEGURO" ? "venta_seguro_id" : "venta_id"} = $2 WHERE id = $1 RETURNING venta_id, venta_seguro_id, etapa`, [id, b.ventaId])).rows[0];
      const faltaCliente = !r.venta_id && (!o.aseguradora_id || Number(o.deducible) > 0);
      const faltaSeguro = !!o.aseguradora_id && !r.venta_seguro_id;
      const entregada = r.etapa === "LISTO" && !faltaCliente && !faltaSeguro;
      if (entregada) await c.query("UPDATE taller_ordenes SET etapa = 'ENTREGADO', entregado_en = now() WHERE id = $1", [id]);
      return { ok: true, entregada };
    });
  });
  /** Entregar una orden lista que ya tiene sus facturas (por si se facturó antes de quedar lista) */
  app.post("/central/taller/ordenes/:id/entregar", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    await enTransaccion(async (c) => {
      const o = await cargar(c, id, empresaDe(req));
      if (o.etapa !== "LISTO") throw new ErrorNegocio("Solo se entrega una orden que está lista");
      const f = (await c.query<{ venta_id: string | null; venta_seguro_id: string | null }>("SELECT venta_id, venta_seguro_id FROM taller_ordenes WHERE id = $1", [id])).rows[0];
      if ((!f.venta_id && (!o.aseguradora_id || Number(o.deducible) > 0)) || (o.aseguradora_id && !f.venta_seguro_id)) throw new ErrorNegocio("Falta facturar la orden antes de entregarla");
      await c.query("UPDATE taller_ordenes SET etapa = 'ENTREGADO', entregado_en = now() WHERE id = $1", [id]);
    });
    return { ok: true };
  });

  // ------------------------------------------------------------------------------------------------ Comisiones de los técnicos
  app.get("/central/taller/comisiones", async (req) => {
    const { desde, hasta } = z.object({ desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.query);
    return (await pool.query(
      `SELECT t.id AS "tecnicoId", t.nombre AS tecnico, t.oficio, COUNT(k.id)::int AS ordenes,
              COALESCE(SUM(k.monto),0)::text AS total, COALESCE(SUM(k.monto) FILTER (WHERE k.pagada_en IS NULL),0)::text AS pendiente
         FROM taller_tecnicos t LEFT JOIN taller_comisiones k ON k.tecnico_id = t.id
          AND ($2::date IS NULL OR (k.creada_en AT TIME ZONE 'America/Santo_Domingo')::date >= $2) AND ($3::date IS NULL OR (k.creada_en AT TIME ZONE 'America/Santo_Domingo')::date <= $3)
        WHERE t.empresa_id = $1 GROUP BY t.id, t.nombre, t.oficio HAVING COUNT(k.id) > 0 ORDER BY t.nombre`, [empresaDe(req), desde ?? null, hasta ?? null])).rows;
  });
  app.post("/central/taller/comisiones/liquidar", async (req) => {
    const b = z.object({ tecnicoId: uuid, hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.body);
    const r = await pool.query(
      `UPDATE taller_comisiones k SET pagada_en = now(), pagada_por = $3 FROM taller_tecnicos t
        WHERE k.tecnico_id = t.id AND t.id = $1 AND t.empresa_id = $2 AND k.pagada_en IS NULL AND (k.creada_en AT TIME ZONE 'America/Santo_Domingo')::date <= $4
        RETURNING k.monto::text`, [b.tecnicoId, empresaDe(req), usuarioDe(req), b.hasta]);
    return { ordenes: r.rowCount, total: r.rows.reduce((a, x) => a.plus(x.monto), new Decimal(0)).toFixed(2) };
  });
}
