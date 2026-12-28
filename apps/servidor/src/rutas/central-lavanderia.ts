import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { PoolClient } from "pg";
import { uuidv7, tieneModulo } from "@factpos/compartido";
import { pool, enTransaccion, ErrorNegocio } from "../db.js";
import { sucursalesDe } from "../sesion.js";

/**
 * Lavandería y tintorería (módulo LAVANDERIA): servicios por prenda o por libra, recibo de la ropa con número y fecha prometida,
 * y el avance RECIBIDO → EN_PROCESO → LISTO → ENTREGADO. El precio y la factura salen del catálogo (cada servicio apunta a una
 * presentación de un producto de tipo servicio), así que cobrar es una factura normal. Aparte del lavado de vehículos.
 * Pide el permiso «admin.lavanderia» y que la empresa tenga el módulo encendido (Datos de la empresa).
 */
const uuid = z.string().uuid();
const UNIDADES = ["PRENDA", "LIBRA", "KILO"] as const;

export async function rutasLavanderia(app: FastifyInstance) {
  const empresaDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-empresa-id"]);
  const usuarioDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-usuario-id"]);

  // Sin el módulo encendido, nada de esto responde
  app.addHook("preHandler", async (req) => {
    if (!req.url.startsWith("/central/lavanderia")) return;
    const r = (await pool.query<{ t: string; m: string[] }>("SELECT tipo_negocio AS t, modulos_extra AS m FROM empresas WHERE id = $1", [empresaDe(req)])).rows[0];
    if (!r || !tieneModulo("LAVANDERIA", r.t, r.m)) throw new ErrorNegocio("El módulo de lavandería no está activado: se enciende en Datos de la empresa", 409);
  });

  const sucursalValida = async (req: { headers: Record<string, unknown> }, sucursalId: string | undefined) => {
    const permitidas = sucursalesDe(req);
    const r = await pool.query<{ id: string }>(
      `SELECT id FROM sucursales WHERE empresa_id = $1 AND activo AND ($2::uuid IS NULL OR id = $2) AND ($3::uuid[] IS NULL OR id = ANY($3::uuid[]))
        ORDER BY tipo = 'ALMACEN', codigo LIMIT 1`, [empresaDe(req), sucursalId ?? null, permitidas]);
    if (!r.rows[0]) throw new ErrorNegocio("Sucursal no válida");
    return r.rows[0].id;
  };

  // ------------------------------------------------------------------------------------------------ Servicios
  /** Precio de lista (el predeterminado de la empresa) de un servicio: solo orientativo, la factura cotiza con las reglas normales */
  const SQL_PRECIO = `(SELECT x.precio::text FROM precios x JOIN listas_precio l ON l.id = x.lista_precio_id AND l.es_predeterminada
                        WHERE x.presentacion_id = sv.presentacion_id AND x.activo ORDER BY x.sucursal_id NULLS FIRST LIMIT 1)`;
  app.get("/central/lavanderia/servicios", async (req) =>
    (await pool.query(
      `SELECT sv.id, sv.nombre, sv.unidad, sv.presentacion_id AS "presentacionId", sv.dias_entrega AS "diasEntrega", sv.activo, ${SQL_PRECIO} AS precio
         FROM lavanderia_servicios sv WHERE sv.empresa_id = $1 ORDER BY sv.activo DESC, sv.nombre`,
      [empresaDe(req)])).rows);
  const Servicio = z.object({
    nombre: z.string().trim().min(2, "Escriba el nombre del servicio").max(80), unidad: z.enum(UNIDADES).default("PRENDA"),
    presentacionId: uuid, diasEntrega: z.coerce.number().int().min(0).max(30).default(2), activo: z.boolean().default(true),
  });
  const presentacionDeLaEmpresa = async (empresaId: string, id: string) => {
    if (!(await pool.query("SELECT 1 FROM presentaciones pr JOIN productos po ON po.id = pr.producto_id WHERE pr.id = $1 AND po.empresa_id = $2", [id, empresaId])).rowCount)
      throw new ErrorNegocio("La presentación elegida no existe en el catálogo");
  };
  const duplicado = (e: unknown) => { if ((e as { code?: string }).code === "23505") throw new ErrorNegocio("Ya hay un servicio con ese nombre"); throw e; };
  app.post("/central/lavanderia/servicios", async (req, rep) => {
    const b = Servicio.parse(req.body);
    await presentacionDeLaEmpresa(empresaDe(req), b.presentacionId);
    const id = uuidv7();
    await pool.query("INSERT INTO lavanderia_servicios (id, empresa_id, nombre, unidad, presentacion_id, dias_entrega, activo) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [id, empresaDe(req), b.nombre, b.unidad, b.presentacionId, b.diasEntrega, b.activo]).catch(duplicado);
    rep.code(201);
    return { id };
  });
  app.put("/central/lavanderia/servicios/:id", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = Servicio.parse(req.body);
    await presentacionDeLaEmpresa(empresaDe(req), b.presentacionId);
    const r = await pool.query("UPDATE lavanderia_servicios SET nombre=$3, unidad=$4, presentacion_id=$5, dias_entrega=$6, activo=$7 WHERE id=$1 AND empresa_id=$2",
      [id, empresaDe(req), b.nombre, b.unidad, b.presentacionId, b.diasEntrega, b.activo]).catch(duplicado);
    if (!r.rowCount) throw new ErrorNegocio("Servicio no encontrado", 404);
    return { ok: true };
  });

  // ------------------------------------------------------------------------------------------------ Órdenes (recibo de la ropa)
  const SQL_ORDEN = `
    SELECT o.id, o.numero::text, o.estado, o.cliente_nombre AS cliente, o.telefono, o.lineas, o.prendas, o.notas, o.venta_id AS "ventaId",
           o.prometida_para::text AS "prometidaPara", o.sucursal_id AS "sucursalId", o.cliente_id AS "clienteId",
           CASE WHEN c.id IS NULL THEN NULL ELSE jsonb_build_object('id', c.id, 'nombre', c.nombre, 'documento', c.documento, 'tipoDocumento', c.tipo_documento, 'telefono', c.telefono, 'correo', c.correo) END AS "clienteDatos",
           o.entrada_en AS "entradaEn", o.listo_en AS "listoEn", o.entregado_en AS "entregadoEn",
           COALESCE((SELECT SUM(a.monto) FROM lavanderia_abonos a WHERE a.orden_id = o.id), 0)::text AS abonado, (o.por_cobrar_id IS NOT NULL) AS "enCaja"
      FROM lavanderia_ordenes o JOIN sucursales s ON s.id = o.sucursal_id LEFT JOIN clientes c ON c.id = o.cliente_id`;
  app.get("/central/lavanderia/ordenes", async (req) => {
    const { estado, sucursalId, buscar } = z.object({ estado: z.enum(["ACTIVAS", "HOY", "TODAS"]).default("ACTIVAS"), sucursalId: uuid.optional(), buscar: z.string().trim().max(40).optional() }).parse(req.query);
    const r = await pool.query(
      `${SQL_ORDEN} WHERE s.empresa_id = $1 AND ($2::uuid[] IS NULL OR s.id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR s.id = $3)
         AND (CASE $4 WHEN 'ACTIVAS' THEN o.estado IN ('RECIBIDO','EN_PROCESO','LISTO')
                      WHEN 'HOY' THEN o.entrada_en >= (now() AT TIME ZONE 'America/Santo_Domingo')::date::timestamp AT TIME ZONE 'America/Santo_Domingo' ELSE TRUE END)
         AND ($5::text IS NULL OR o.numero::text = $5 OR o.cliente_nombre ILIKE '%' || $5 || '%' OR o.telefono ILIKE '%' || $5 || '%')
        ORDER BY o.prometida_para, o.entrada_en DESC LIMIT 300`, [empresaDe(req), sucursalesDe(req), sucursalId ?? null, estado, buscar || null]);
    // Total estimado con el precio de lista (la factura final cotiza con las reglas normales, ofertas y ITBIS incluidos)
    const ids = [...new Set(r.rows.flatMap((o: { lineas: { presentacionId: string }[] }) => o.lineas.map((l) => l.presentacionId)))];
    const precios = new Map<string, number>();
    if (ids.length) {
      for (const f of (await pool.query<{ id: string; precio: string | null }>(
        `SELECT pr.id, (SELECT x.precio::text FROM precios x JOIN listas_precio l ON l.id = x.lista_precio_id AND l.es_predeterminada
                         WHERE x.presentacion_id = pr.id AND x.activo ORDER BY x.sucursal_id NULLS FIRST LIMIT 1) AS precio
           FROM presentaciones pr WHERE pr.id = ANY($1::uuid[])`, [ids])).rows) if (f.precio) precios.set(f.id, Number(f.precio));
    }
    return r.rows.map((o: { lineas: { presentacionId: string; cantidad: number }[] }) => ({
      ...o, totalEstimado: o.lineas.every((l) => precios.has(l.presentacionId)) ? o.lineas.reduce((a, l) => a + (precios.get(l.presentacionId) ?? 0) * l.cantidad, 0).toFixed(2) : null }));
  });
  app.post("/central/lavanderia/ordenes", async (req, rep) => {
    const b = z.object({
      clienteId: uuid.nullish(), clienteNombre: z.string().trim().min(2, "Escriba el nombre del cliente").max(80), telefono: z.string().trim().max(30).nullish(),
      servicios: z.array(z.object({ servicioId: uuid, cantidad: z.coerce.number().positive().max(9999) })).min(1, "Agregue al menos un servicio").max(30),
      prendas: z.coerce.number().int().min(0).max(999).default(0), prometidaPara: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      notas: z.string().trim().max(500).nullish(), sucursalId: uuid.optional(),
    }).parse(req.body);
    const empresaId = empresaDe(req);
    const sucursalId = await sucursalValida(req, b.sucursalId);
    const out = await enTransaccion(async (c) => {
      const ids = [...new Set(b.servicios.map((s) => s.servicioId))];
      const serv = (await c.query<{ id: string; nombre: string; unidad: string; presentacion_id: string; dias_entrega: number }>(
        "SELECT id, nombre, unidad, presentacion_id, dias_entrega FROM lavanderia_servicios WHERE empresa_id = $1 AND activo AND id = ANY($2::uuid[])", [empresaId, ids])).rows;
      if (serv.length !== ids.length) throw new ErrorNegocio("Uno de los servicios ya no está disponible");
      const lineas = b.servicios.map((s) => {
        const d = serv.find((x) => x.id === s.servicioId)!;
        if (d.unidad === "PRENDA" && !Number.isInteger(s.cantidad)) throw new ErrorNegocio(`«${d.nombre}» se cobra por prenda: la cantidad debe ser un número entero`);
        return { servicioId: d.id, servicio: d.nombre, unidad: d.unidad, presentacionId: d.presentacion_id, cantidad: s.cantidad };
      });
      if (b.clienteId && !(await c.query("SELECT 1 FROM clientes WHERE id = $1 AND empresa_id = $2", [b.clienteId, empresaId])).rowCount) throw new ErrorNegocio("Cliente no encontrado", 404);
      const dias = Math.max(...serv.map((x) => x.dias_entrega));
      await c.query("SELECT pg_advisory_xact_lock(hashtext('lavanderia:' || $1))", [sucursalId]);
      const id = uuidv7();
      const n = (await c.query<{ numero: string }>(
        `INSERT INTO lavanderia_ordenes (id, sucursal_id, numero, cliente_id, cliente_nombre, telefono, lineas, prendas, prometida_para, notas, creada_por)
         VALUES ($1,$2,(SELECT COALESCE(MAX(numero),0)+1 FROM lavanderia_ordenes WHERE sucursal_id = $2),$3,$4,$5,$6::jsonb,$7,
                 COALESCE($8::date, ((now() AT TIME ZONE 'America/Santo_Domingo')::date + $9::int)),$10,$11) RETURNING numero::text, prometida_para::text AS p`,
        [id, sucursalId, b.clienteId ?? null, b.clienteNombre, b.telefono ?? null, JSON.stringify(lineas), b.prendas, b.prometidaPara ?? null, dias, b.notas ?? null, usuarioDe(req)])).rows[0] as { numero: string; p: string };
      return { id, numero: n.numero, prometidaPara: n.p };
    });
    rep.code(201);
    return out;
  });

  const cargar = async (c: PoolClient, id: string, empresaId: string) => {
    const o = (await c.query<{ id: string; estado: string }>(
      "SELECT o.id, o.estado FROM lavanderia_ordenes o JOIN sucursales s ON s.id = o.sucursal_id WHERE o.id = $1 AND s.empresa_id = $2 FOR UPDATE OF o", [id, empresaId])).rows[0];
    if (!o) throw new ErrorNegocio("Orden no encontrada", 404);
    return o;
  };
  /** Resumen del día (hora de Santo Domingo): lo que entró, salió y sigue pendiente, y lo abonado hoy */
  app.get("/central/lavanderia/resumen", async (req) => {
    const { sucursalId } = z.object({ sucursalId: uuid.optional() }).parse(req.query);
    const r = await pool.query(
      `WITH hoy AS (SELECT (now() AT TIME ZONE 'America/Santo_Domingo')::date AS d), o AS (
         SELECT o.*, (o.entrada_en AT TIME ZONE 'America/Santo_Domingo')::date AS entro, (o.entregado_en AT TIME ZONE 'America/Santo_Domingo')::date AS salio
           FROM lavanderia_ordenes o JOIN sucursales s ON s.id = o.sucursal_id
          WHERE s.empresa_id = $1 AND ($2::uuid[] IS NULL OR s.id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR s.id = $3))
       SELECT COUNT(*) FILTER (WHERE entro = (SELECT d FROM hoy) AND estado <> 'CANCELADO')::int AS "recibidasHoy",
              COUNT(*) FILTER (WHERE salio = (SELECT d FROM hoy) AND estado = 'ENTREGADO')::int AS "entregadasHoy",
              COUNT(*) FILTER (WHERE estado IN ('RECIBIDO','EN_PROCESO'))::int AS "enProceso",
              COUNT(*) FILTER (WHERE estado = 'LISTO')::int AS "listas",
              COUNT(*) FILTER (WHERE estado = 'LISTO' AND listo_en < now() - interval '3 days')::int AS "sinRecoger",
              COUNT(*) FILTER (WHERE estado IN ('RECIBIDO','EN_PROCESO','LISTO') AND prometida_para = (SELECT d FROM hoy))::int AS "paraHoy",
              COUNT(*) FILTER (WHERE estado IN ('RECIBIDO','EN_PROCESO') AND prometida_para < (SELECT d FROM hoy))::int AS "atrasadas",
              COALESCE((SELECT SUM(a.monto) FROM lavanderia_abonos a JOIN o ON o.id = a.orden_id WHERE (a.creado_en AT TIME ZONE 'America/Santo_Domingo')::date = (SELECT d FROM hoy)), 0)::text AS "abonadoHoy"
         FROM o`, [empresaDe(req), sucursalesDe(req), sucursalId ?? null]);
    return r.rows[0];
  });
  /** RECIBIDO → EN_PROCESO → LISTO · CANCELADO desde cualquier estado abierto */
  app.post("/central/lavanderia/ordenes/:id/estado", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const { estado } = z.object({ estado: z.enum(["EN_PROCESO", "LISTO", "CANCELADO"]) }).parse(req.body);
    await enTransaccion(async (c) => {
      const o = await cargar(c, id, empresaDe(req));
      const validas: Record<string, string[]> = { EN_PROCESO: ["RECIBIDO"], LISTO: ["RECIBIDO", "EN_PROCESO"], CANCELADO: ["RECIBIDO", "EN_PROCESO", "LISTO"] };
      if (!validas[estado].includes(o.estado)) throw new ErrorNegocio(`No se puede pasar a ${estado} desde ${o.estado}`);
      if (estado === "CANCELADO" && (await c.query("SELECT 1 FROM lavanderia_abonos WHERE orden_id = $1 LIMIT 1", [id])).rowCount) {
        throw new ErrorNegocio("Esta orden tiene abonos: no se cancela. Cobre lo que falte o resuelva la devolución del abono con el administrador.");
      }
      await c.query(`UPDATE lavanderia_ordenes SET estado = $2::varchar, listo_en = CASE WHEN $2::varchar = 'LISTO' THEN now() ELSE listo_en END WHERE id = $1`, [id, estado]);
    });
    return { ok: true };
  });
  /** Abono (pago adelantado) al recibir o mientras la ropa está en proceso. Se guarda aquí; al entregar, entra a la factura como pago previo. */
  app.post("/central/lavanderia/ordenes/:id/abonos", async (req, rep) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = z.object({ monto: z.string().regex(/^\d+(\.\d{1,2})?$/), formaPago: z.enum(["EFECTIVO", "TARJETA", "TRANSFERENCIA", "OTRO"]).default("EFECTIVO"), referencia: z.string().trim().max(60).optional() }).parse(req.body);
    if (!(Number(b.monto) > 0)) throw new ErrorNegocio("El abono debe ser mayor que cero");
    const abonoId = uuidv7();
    const numero = await enTransaccion(async (c) => {
      const o = await cargar(c, id, empresaDe(req));
      if (!["RECIBIDO", "EN_PROCESO", "LISTO"].includes(o.estado)) throw new ErrorNegocio("Solo se abona a una orden abierta");
      if ((await c.query("SELECT por_cobrar_id FROM lavanderia_ordenes WHERE id = $1", [id])).rows[0].por_cobrar_id) throw new ErrorNegocio("La orden ya está en caja para cobrarse");
      const n = (await c.query<{ n: number }>("SELECT COALESCE(MAX(numero),0)+1 AS n FROM lavanderia_abonos WHERE orden_id = $1", [id])).rows[0].n;
      await c.query("INSERT INTO lavanderia_abonos (id, orden_id, numero, monto, forma_pago, referencia, usuario_id) VALUES ($1,$2,$3,$4,$5,$6,$7)", [abonoId, id, n, b.monto, b.formaPago, b.referencia || null, usuarioDe(req)]);
      return n;
    });
    rep.code(201);
    return { id: abonoId, numero };
  });
  app.get("/central/lavanderia/ordenes/:id/abonos", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    return (await pool.query(
      `SELECT a.id, a.numero, a.monto::text, a.forma_pago AS "formaPago", a.referencia, a.creado_en AS "creadoEn"
         FROM lavanderia_abonos a JOIN lavanderia_ordenes o ON o.id = a.orden_id JOIN sucursales s ON s.id = o.sucursal_id
        WHERE a.orden_id = $1 AND s.empresa_id = $2 ORDER BY a.numero`, [id, empresaDe(req)])).rows;
  });
  /** La orden se facturó (desde Nueva factura): queda ENTREGADA y enlazada a su factura */
  app.post("/central/lavanderia/ordenes/:id/factura", async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const { ventaId } = z.object({ ventaId: uuid }).parse(req.body);
    await enTransaccion(async (c) => {
      const o = await cargar(c, id, empresaDe(req));
      if (o.estado !== "LISTO") throw new ErrorNegocio("Solo se cobra y entrega una orden que ya está lista");
      if ((await c.query("SELECT 1 FROM lavanderia_abonos WHERE orden_id = $1 LIMIT 1", [id])).rowCount) throw new ErrorNegocio("Esta orden tiene abonos: se cobra desde «Enviar a caja», para que lo abonado entre como pago");
      if (!(await c.query("SELECT 1 FROM ventas v JOIN sucursales s ON s.id = v.sucursal_id WHERE v.id = $1 AND s.empresa_id = $2", [ventaId, empresaDe(req)])).rowCount) throw new ErrorNegocio("Factura no encontrada", 404);
      await c.query("UPDATE lavanderia_ordenes SET estado = 'ENTREGADO', entregado_en = now(), venta_id = $2 WHERE id = $1", [id, ventaId]);
    });
    return { ok: true };
  });
}
