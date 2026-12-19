import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const leer = (r: string) => readFileSync(join(__dirname, r), "utf8").replace(/\r\n/g, "\n");
const app = leer("../../terminal/src/App.tsx");
const cobros = leer("../../terminal/src/CajaCobros.tsx");

describe("Caja v2 · solo cobros", () => {
  it("es una aplicación aparte (cobros.html) con el mismo código y la caja de siempre no cambia", () => {
    expect(existsSync(join(__dirname, "../../terminal/cobros.html"))).toBe(true);
    expect(leer("../../terminal/vite.config.ts")).toContain("cobros.html");
    expect(app).toContain("const MODO_COBROS = /\\/cobros(\\.html)?$/.test(location.pathname)");
  });
  it("solo funciona si la empresa encendió el módulo COBROS", () => {
    expect(app).toContain('config.modulosExtra?.includes("COBROS")');
  });
  it("no arma ventas: solo muestra la cola de ventas enviadas y el turno", () => {
    expect(cobros).toContain("PanelPorCobrar");
    expect(cobros).toContain("TurnoCaja");
    expect(cobros).not.toContain("<Venta ");
    expect(cobros).not.toContain("Catalogo");
  });
  it("la migración amplía la restricción de módulos con COBROS y los que ya existían", () => {
    const sql = leer("../../../db/migrations/0190_modulo_cobros.sql");
    for (const m of ["MESAS", "LAVADO", "SALON", "GOMERA", "BOUTIQUE", "COBROS"]) expect(sql).toContain(`'${m}'`);
  });
  it("cada venta enviada puede llevar su origen y referencia; sin origen se muestra como Vendedor", () => {
    const sql = leer("../../../db/migrations/0191_por_cobrar_origen.sql");
    expect(sql).not.toContain("IN ('"); // sin lista fija de tipos de negocio
    expect(leer("./rutas/central-facturas.ts")).toContain("origen: z.string().trim().min(1).max(30).optional()");
    expect(leer("./rutas/por-cobrar.ts")).toContain("COALESCE(v.origen, 'Vendedor') AS origen");
    expect(cobros).toContain("conOrigen");
    expect(leer("../../terminal/src/Venta.tsx")).not.toContain("conOrigen");
  });
  it("la cola solo muestra los orígenes que el negocio tiene (no mezcla tipos de negocio)", () => {
    expect(leer("../../terminal/src/PorCobrar.tsx")).toContain("new Set(lista.map(origenDe))");
  });
});
