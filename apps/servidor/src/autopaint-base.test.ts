import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");
const raiz = "../../../";

describe("AutoPaint · base (vehículos y recepción)", () => {
  const sql = leer(raiz + "db/migrations/0184_autopaint_base.sql");
  const rutas = leer("./rutas/central-autopaint.ts");
  const sesion = leer("./sesion.ts");
  const app = leer("./aplicacion.ts");

  it("la migración agrega el tipo AUTOPAINT sin quitar ninguno de los existentes", () => {
    for (const t of ["TIENDA", "RESTAURANTE", "BAR", "DISCOTECA", "COMIDA_RAPIDA", "MUEBLERIA", "FARMACIA", "AUTOPAINT"]) expect(sql).toContain(`'${t}'`);
  });
  it("las tablas son propias (ap_) y la placa es única por empresa", () => {
    for (const t of ["ap_vehiculos", "ap_recepciones", "ap_danos"]) expect(sql).toContain(`CREATE TABLE IF NOT EXISTS ${t}`);
    expect(sql).toContain("UNIQUE (empresa_id, placa)");
    expect(sql).toContain("UNIQUE (empresa_id, numero)");
    // no toca ninguna otra tabla salvo la lista de tipos de empresas
    expect(sql.match(/ALTER TABLE (\w+)/g)).toEqual(["ALTER TABLE empresas", "ALTER TABLE empresas"]);
  });
  it("escribir pide el permiso admin.autopaint, registrado y mapeado a la ruta", () => {
    expect(sesion).toContain('id: "admin.autopaint"');
    expect(sesion).toContain('[/^\\/central\\/autopaint/, "admin.autopaint"]');
    expect(app).toContain("rutasCentralAutopaint");
  });
  it("recibir exige la firma, numera con candado y guarda los daños", () => {
    expect(rutas).toContain("Falta el nombre de quien entrega el vehículo");
    expect(rutas).toContain("pg_advisory_xact_lock(hashtext('autopaint-recepcion:'");
    expect(rutas).toContain("INSERT INTO ap_danos");
    expect(rutas).toContain("ON CONFLICT (empresa_id, placa)");
  });
  it("todo se filtra por la empresa y una recepción recibida no se borra", () => {
    expect(rutas).toContain("WHERE v.empresa_id = $1");
    expect(rutas).toContain("AND estado = 'BORRADOR'");
    expect(rutas).not.toContain("DELETE FROM");
  });
  it("las fechas de entrega salen como YYYY-MM-DD", () => {
    expect(rutas).not.toContain('r.fecha_prometida AS "fechaPrometida"');
    expect(rutas).toContain("to_char(r.fecha_prometida, 'YYYY-MM-DD')");
  });
});

describe("AutoPaint · pantallas de la administración", () => {
  const app = leer("../../admin/src/App.tsx");
  const rec = leer("../../admin/src/paginas/AutoPaintRecepcion.tsx");
  const veh = leer("../../admin/src/paginas/AutoPaintVehiculos.tsx");
  const porTipo = leer("../../../packages/compartido/src/modulos-por-tipo.ts");

  it("el menú las muestra solo con el permiso y solo a AUTOPAINT", () => {
    expect(app).toContain('id: "ap-recepcion"');
    expect(app).toContain('id: "ap-vehiculos"');
    expect(app).toContain('p: ["admin.autopaint"]');
    expect(porTipo).toContain('"ap-recepcion": ["AUTOPAINT"]');
    expect(porTipo).toContain('"ap-vehiculos": ["AUTOPAINT"]');
  });
  it("la recepción tiene tres pasos, diagrama de carrocería y firma", () => {
    expect(rec).toContain("Datos del cliente y vehículo");
    expect(rec).toContain("Inspección de la carrocería");
    expect(rec).toContain("Firma y entrega");
    expect(rec).toContain("DIAGRAMA");
    expect(rec).toContain("/central/autopaint/placa/");
  });
  it("la lista de vehículos busca por placa y muestra el historial", () => {
    expect(veh).toContain("Buscar por placa, chasis, marca, modelo o propietario");
    expect(veh).toContain("Historial en el taller");
  });
});
