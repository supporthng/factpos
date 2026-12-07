import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const leer = (r: string) => readFileSync(join(__dirname, r), "utf8").replace(/\r\n/g, "\n");
const sql = leer("../../../db/migrations/0182_solicitudes_anulacion.sql");
const facturas = leer("./rutas/central-facturas.ts");
const sync = leer("./rutas/central-sync.ts");
const worker = leer("./sync/anulaciones.ts");
const suc = leer("./sync/sucursal.ts");
const app = leer("./aplicacion.ts");
const ui = leer("../../admin/src/paginas/Facturas.tsx");

describe("Anular desde el celular: solicitud a la sucursal", () => {
  it("la tabla es nueva y solo permite una solicitud pendiente por factura", () => {
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS anulaciones_solicitadas");
    expect(sql).toContain("CREATE UNIQUE INDEX IF NOT EXISTS uq_anulacion_pendiente ON anulaciones_solicitadas (venta_id) WHERE estado = 'PENDIENTE'");
    for (const e of ["PENDIENTE", "APLICADA", "FALLIDA", "CANCELADA", "VENCIDA"]) expect(sql).toContain(`'${e}'`);
    expect(sql).not.toMatch(/ALTER TABLE/);
  });
  it("desde la nube pide el permiso de supervisor antes de dejar la solicitud", () => {
    const permiso = facturas.indexOf('if (!tienePermiso(permisos(req), "venta.anular")) throw new ErrorNegocio("Anular una factura requiere permiso de supervisor", 403);');
    const solicitud = facturas.indexOf("return solicitarAnulacion(empresaDe(req), usuarioDe(req), v, b.motivo);");
    expect(permiso).toBeGreaterThan(-1);
    expect(solicitud).toBeGreaterThan(permiso);
  });
  it("en el servidor de la sucursal la anulación sigue siendo directa, con turno abierto", () => {
    expect(facturas).toContain("const r = await anularVenta(c, { cajaId: t.rows[0].caja_id, ventaId: id, usuarioId, supervisorId: usuarioId, motivo: b.motivo, corregir: false });");
    expect(facturas).toContain("No hay un turno abierto en la sucursal para registrar la devolución");
  });
  it("la solicitud queda en la auditoría y la cancelación también exige el permiso", () => {
    expect(facturas).toContain("'venta.anular.solicitada'");
    expect(facturas).toContain('app.post("/central/facturas/:id/cancelar-anulacion"');
  });
  it("la descarga normal trae lo pendiente de SU sucursal, sin pedidos extra a la nube", () => {
    expect(sync).toContain("WHERE sucursal_id = $1 AND estado = 'PENDIENTE' ORDER BY solicitado_en LIMIT 20");
    expect(sync).toContain("versionPrincipal: versionActual(), anulaciones };");
  });
  it("el resultado solo lo acepta con la clave de esa sucursal y sin sesión de usuario", () => {
    expect(sync).toContain('app.post("/central/sync/anulaciones/:id/resultado"');
    const cuerpo = sync.slice(sync.indexOf('app.post("/central/sync/anulaciones/:id/resultado"'));
    expect(cuerpo.indexOf("await verificarConexion(req, b.sucursalId);")).toBeGreaterThan(-1);
    expect(app).toContain("/^\\/central\\/sync\\/anulaciones\\/[0-9a-f-]{36}\\/resultado$/.test(ruta)");
  });
  it("el servidor de la sucursal usa la función de siempre y espera si no hay caja abierta", () => {
    expect(worker).toContain("await anularVenta(c, {");
    expect(worker).toContain("Esperando que se abra una caja en la sucursal");
    expect(worker).toContain('estado: "FALLIDA"');
    expect(worker).toContain("/ya fue anulada/i");
  });
  it("la sincronización lo atiende en cada vuelta sin poder detenerla", () => {
    expect(suc).toContain("await atenderAnulaciones(pedir, configSync().sucursalId, b.anulaciones).catch(() => {});");
  });
  it("la pantalla de Facturas muestra el estado y deja cancelar la solicitud", () => {
    expect(ui).toContain("cancelar-anulacion");
    expect(ui).toContain("Solicitud enviada a la sucursal");
    expect(ui).toContain('d.solicitudAnulacion?.estado === "PENDIENTE"');
  });
});
