import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { uuidv7 } from "@factpos/compartido";
import { pool, enTransaccion, ErrorNegocio } from "../db.js";

const uuid = z.string().uuid();
const empresaDe = (req: { headers: Record<string, unknown> }) => uuid.parse(req.headers["x-empresa-id"]);

/**
 * AutoPaint (talleres de desabolladura y pintura): vehículos y recepción con inspección de daños.
 * Solo lo usan las empresas de tipo AUTOPAINT (la pantalla se esconde para los demás tipos); escribir pide el permiso «admin.autopaint».
 * Las piezas, tipos de daño, accesorios y niveles de combustible salen de aquí para que la pantalla y el servidor usen la misma lista.
 */
export const COMBUSTIBLES = ["VACIO", "CUARTO", "MEDIO", "TRES_CUARTOS", "LLENO"] as const;
export const TIPOS_DANO = ["GOLPE", "RAYON", "ABOLLADURA", "PIEZA_ROTA", "PIEZA_FALTANTE"] as const;
export const SERVICIOS_DANO = ["PINTURA", "DESABOLLADURA", "AMBOS", "REPUESTO", "PULIDO"] as const;
export const PIEZAS = [
  "Bonete", "Bumper delantero", "Bumper trasero", "Guardalodo delantero izq.", "Guardalodo delantero der.", "Guardalodo trasero izq.", "Guardalodo trasero der.",
  "Puerta delantera izq.", "Puerta delantera der.", "Puerta trasera izq.", "Puerta trasera der.", "Techo", "Baúl", "Parabrisas", "Luneta", "Retrovisor izq.", "Retrovisor der.", "Faldón izq.", "Faldón der.",
] as const;
export const ACCESORIOS = ["Gato y llanta", "Radio", "Alfombras", "Triángulo", "Extintor", "Antena"] as const;

const placaNorm = (p: string) => p.toUpperCase().replace(/[^A-Z0-9]/g, "");

const vehiculoSchema = z.object({
  placa: z.string().trim().min(3).max(15).transform(placaNorm).refine((p) => p.length >= 3, "Placa no válida"),
  chasis: z.string().trim().max(30).nullable().default(null),
  marca: z.string().trim().min(1).max(40),
  modelo: z.string().trim().min(1).max(40),
  anio: z.number().int().min(1950).max(2100).nullable().default(null),
  color: z.string().trim().max(40).nullable().default(null),
  propietario: z.string().trim().max(120).nullable().default(null),
  documento: z.string().trim().max(20).nullable().default(null),
  telefono: z.string().trim().max(30).nullable().default(null),
  clienteId: uuid.nullable().default(null),
});

const recepcionSchema = z.object({
  vehiculo: vehiculoSchema,
  sucursalId: uuid.nullable().default(null),
  combustible: z.enum(COMBUSTIBLES).default("MEDIO"),
  kilometraje: z.number().int().min(0).max(2_000_000).nullable().default(null),
  fechaPrometida: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  aseguradora: z.string().trim().max(80).nullable().default(null),
  accesorios: z.array(z.enum(ACCESORIOS)).max(ACCESORIOS.length).default([]),
  observaciones: z.string().trim().max(1000).nullable().default(null),
  firmadoPor: z.string().trim().max(120).nullable().default(null),
  danos: z.array(z.object({
    pieza: z.string().trim().min(2).max(40),
    tipo: z.enum(TIPOS_DANO),
    servicio: z.enum(SERVICIOS_DANO).default("PINTURA"),
    nota: z.string().trim().max(200).nullable().default(null),
  })).max(40).default([]),
  /** BORRADOR se puede seguir editando; RECIBIDA exige la firma y deja la recepción cerrada. */
  estado: z.enum(["BORRADOR", "RECIBIDA"]).default("RECIBIDA"),
});

export async function rutasCentralAutopaint(app: FastifyInstance) {
  app.get("/central/autopaint/catalogos", async () => ({
    combustibles: COMBUSTIBLES, tiposDano: TIPOS_DANO, serviciosDano: SERVICIOS_DANO, piezas: PIEZAS, accesorios: ACCESORIOS,
  }));

  /** Lista de vehículos con sus visitas; «q» busca por placa, chasis, marca, modelo o propietario. */
  app.get("/central/autopaint/vehiculos", async (req) => {
    const f = z.object({ q: z.string().trim().max(60).optional() }).parse(req.query);
    const r = await pool.query(
      `SELECT v.id, v.placa, v.chasis, v.marca, v.modelo, v.anio, v.color, v.propietario, v.documento, v.telefono,
              COUNT(r.id) FILTER (WHERE r.estado = 'RECIBIDA')::int AS visitas,
              MAX(r.creado_en) FILTER (WHERE r.estado = 'RECIBIDA') AS "ultimaVisita"
         FROM ap_vehiculos v LEFT JOIN ap_recepciones r ON r.vehiculo_id = v.id
        WHERE v.empresa_id = $1
          AND ($2::text IS NULL OR ($3::text <> '' AND v.placa LIKE $3 || '%') OR v.chasis ILIKE '%' || $2 || '%' OR v.marca ILIKE '%' || $2 || '%'
               OR v.modelo ILIKE '%' || $2 || '%' OR v.propietario ILIKE '%' || $2 || '%')
        GROUP BY v.id ORDER BY MAX(r.creado_en) DESC NULLS LAST, v.placa LIMIT 300`,
      [empresaDe(req), f.q || null, placaNorm(f.q ?? "")]);
    return r.rows;
  });

  /** Para autollenar la recepción cuando la placa ya vino antes. Devuelve null si es un vehículo nuevo. */
  app.get("/central/autopaint/placa/:placa", async (req) => {
    const placa = placaNorm(z.string().max(20).parse((req.params as { placa: string }).placa));
    if (placa.length < 3) return null;
    const v = (await pool.query(
      `SELECT v.id, v.placa, v.chasis, v.marca, v.modelo, v.anio, v.color, v.propietario, v.documento, v.telefono, v.cliente_id AS "clienteId",
              (SELECT COUNT(*)::int FROM ap_recepciones r WHERE r.vehiculo_id = v.id AND r.estado = 'RECIBIDA') AS visitas
         FROM ap_vehiculos v WHERE v.empresa_id = $1 AND v.placa = $2`, [empresaDe(req), placa])).rows[0];
    return v ?? null;
  });

  app.get("/central/autopaint/vehiculos/:id", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const e = empresaDe(req);
    const v = (await pool.query(
      `SELECT id, placa, chasis, marca, modelo, anio, color, propietario, documento, telefono, cliente_id AS "clienteId"
         FROM ap_vehiculos WHERE id = $1 AND empresa_id = $2`, [id, e])).rows[0];
    if (!v) throw new ErrorNegocio("Vehículo no encontrado", 404);
    const historial = (await pool.query(
      `SELECT r.id, r.numero::text AS numero, r.estado, r.creado_en AS fecha, r.kilometraje, to_char(r.fecha_prometida, 'YYYY-MM-DD') AS "fechaPrometida",
              (SELECT COUNT(*)::int FROM ap_danos d WHERE d.recepcion_id = r.id) AS danos
         FROM ap_recepciones r WHERE r.vehiculo_id = $1 AND r.empresa_id = $2 ORDER BY r.creado_en DESC LIMIT 100`, [id, e])).rows;
    return { ...v, historial };
  });

  /** Corregir los datos del vehículo o del propietario. La placa no cambia aquí: es lo que lo identifica. */
  app.patch("/central/autopaint/vehiculos/:id", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const b = vehiculoSchema.omit({ placa: true, clienteId: true }).partial().parse(req.body);
    const r = await pool.query(
      `UPDATE ap_vehiculos SET chasis = COALESCE($3, chasis), marca = COALESCE($4, marca), modelo = COALESCE($5, modelo), anio = COALESCE($6, anio),
              color = COALESCE($7, color), propietario = COALESCE($8, propietario), documento = COALESCE($9, documento), telefono = COALESCE($10, telefono),
              actualizado_en = now()
        WHERE id = $1 AND empresa_id = $2`,
      [id, empresaDe(req), b.chasis ?? null, b.marca ?? null, b.modelo ?? null, b.anio ?? null, b.color ?? null, b.propietario ?? null, b.documento ?? null, b.telefono ?? null]);
    if (!r.rowCount) throw new ErrorNegocio("Vehículo no encontrado", 404);
    return { ok: true };
  });

  app.get("/central/autopaint/recepciones", async (req) => {
    const f = z.object({ estado: z.enum(["BORRADOR", "RECIBIDA", "CANCELADA"]).optional() }).parse(req.query);
    const r = await pool.query(
      `SELECT r.id, r.numero::text AS numero, r.estado, r.creado_en AS fecha, to_char(r.fecha_prometida, 'YYYY-MM-DD') AS "fechaPrometida", r.aseguradora,
              v.placa, v.marca, v.modelo, v.anio, v.color, v.propietario,
              (SELECT COUNT(*)::int FROM ap_danos d WHERE d.recepcion_id = r.id) AS danos
         FROM ap_recepciones r JOIN ap_vehiculos v ON v.id = r.vehiculo_id
        WHERE r.empresa_id = $1 AND ($2::text IS NULL OR r.estado = $2)
        ORDER BY r.creado_en DESC LIMIT 300`, [empresaDe(req), f.estado ?? null]);
    return r.rows;
  });

  app.get("/central/autopaint/recepciones/:id", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const e = empresaDe(req);
    const r = (await pool.query(
      `SELECT r.id, r.numero::text AS numero, r.estado, r.creado_en AS fecha, r.combustible, r.kilometraje, to_char(r.fecha_prometida, 'YYYY-MM-DD') AS "fechaPrometida",
              r.aseguradora, r.accesorios, r.observaciones, r.firmado_por AS "firmadoPor", r.firmado_en AS "firmadoEn", r.sucursal_id AS "sucursalId",
              v.id AS "vehiculoId", v.placa, v.chasis, v.marca, v.modelo, v.anio, v.color, v.propietario, v.documento, v.telefono
         FROM ap_recepciones r JOIN ap_vehiculos v ON v.id = r.vehiculo_id WHERE r.id = $1 AND r.empresa_id = $2`, [id, e])).rows[0];
    if (!r) throw new ErrorNegocio("Recepción no encontrada", 404);
    const danos = (await pool.query(
      `SELECT id, pieza, tipo, servicio, nota FROM ap_danos WHERE recepcion_id = $1 ORDER BY orden`, [id])).rows;
    return { ...r, danos };
  });

  /**
   * Recibir un vehículo: crea o actualiza el vehículo por su placa, abre la recepción con su número y guarda los daños marcados.
   * Recibida exige la firma de quien entrega el vehículo; el borrador se puede guardar sin ella.
   */
  app.post("/central/autopaint/recepciones", async (req, rep) => {
    const b = recepcionSchema.parse(req.body);
    if (b.estado === "RECIBIDA" && !b.firmadoPor) throw new ErrorNegocio("Falta el nombre de quien entrega el vehículo (firma de recepción)", 400);
    const e = empresaDe(req);
    const usuario = z.string().uuid().safeParse(req.headers["x-usuario-id"]).data ?? null;
    const out = await enTransaccion(async (c) => {
      const v = b.vehiculo;
      const vid = (await c.query<{ id: string }>(
        `INSERT INTO ap_vehiculos (id, empresa_id, placa, chasis, marca, modelo, anio, color, cliente_id, propietario, documento, telefono)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (empresa_id, placa) DO UPDATE SET
           chasis = COALESCE(EXCLUDED.chasis, ap_vehiculos.chasis), marca = EXCLUDED.marca, modelo = EXCLUDED.modelo,
           anio = COALESCE(EXCLUDED.anio, ap_vehiculos.anio), color = COALESCE(EXCLUDED.color, ap_vehiculos.color),
           cliente_id = COALESCE(EXCLUDED.cliente_id, ap_vehiculos.cliente_id), propietario = COALESCE(EXCLUDED.propietario, ap_vehiculos.propietario),
           documento = COALESCE(EXCLUDED.documento, ap_vehiculos.documento), telefono = COALESCE(EXCLUDED.telefono, ap_vehiculos.telefono),
           actualizado_en = now()
         RETURNING id`,
        [uuidv7(), e, v.placa, v.chasis || null, v.marca, v.modelo, v.anio, v.color || null, v.clienteId, v.propietario || null, v.documento || null, v.telefono || null])).rows[0]!.id;
      await c.query("SELECT pg_advisory_xact_lock(hashtext('autopaint-recepcion:' || $1))", [e]);
      const numero = (await c.query<{ n: string }>("SELECT (COALESCE(MAX(numero), 0) + 1)::text AS n FROM ap_recepciones WHERE empresa_id = $1", [e])).rows[0]!.n;
      const id = uuidv7();
      await c.query(
        `INSERT INTO ap_recepciones (id, empresa_id, sucursal_id, numero, vehiculo_id, estado, combustible, kilometraje, fecha_prometida, aseguradora,
                                     accesorios, observaciones, firmado_por, firmado_en, usuario_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, CASE WHEN $13::text IS NULL THEN NULL ELSE now() END, $14)`,
        [id, e, b.sucursalId, numero, vid, b.estado, b.combustible, b.kilometraje, b.fechaPrometida, b.aseguradora || null, b.accesorios, b.observaciones || null, b.firmadoPor || null, usuario]);
      let orden = 1;
      for (const d of b.danos) {
        await c.query("INSERT INTO ap_danos (id, recepcion_id, pieza, tipo, servicio, nota, orden) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [uuidv7(), id, d.pieza, d.tipo, d.servicio, d.nota || null, orden++]);
      }
      return { id, numero, vehiculoId: vid };
    });
    rep.code(201);
    return out;
  });

  /** Una recepción en borrador se cancela; una ya recibida no se borra (queda el rastro). */
  app.delete("/central/autopaint/recepciones/:id", async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const r = await pool.query("UPDATE ap_recepciones SET estado = 'CANCELADA' WHERE id = $1 AND empresa_id = $2 AND estado = 'BORRADOR'", [id, empresaDe(req)]);
    if (!r.rowCount) throw new ErrorNegocio("Solo se cancela una recepción en borrador", 409);
    return { ok: true };
  });
}
