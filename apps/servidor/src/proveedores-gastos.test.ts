import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("Proveedores y Gastos (FactPOS Lite)", () => {
  const mig = leer("../../../db/migrations/0183_gastos_negocio.sql");
  const gastos = leer("./rutas/central-gastos.ts");
  const prov = leer("./rutas/central-proveedores.ts");
  const app = leer("./aplicacion.ts");
  const admin = leer("../../admin/src/App.tsx");

  it("la migración solo agrega una tabla nueva", () => {
    expect(mig).toContain("CREATE TABLE IF NOT EXISTS gastos_negocio");
    expect(mig).not.toMatch(/ALTER TABLE|DROP |DELETE FROM|UPDATE /);
  });
  it("los gastos se anulan, no se borran, y siempre se filtran por empresa", () => {
    expect(gastos).toContain("SET anulado = TRUE");
    expect(gastos).not.toMatch(/DELETE FROM/);
    expect(gastos).toContain("WHERE empresa_id = $1 AND NOT anulado");
    expect(gastos).toContain("WHERE id = $1 AND empresa_id = $2 AND NOT anulado");
  });
  it("proveedores filtra por empresa y no toca las compras", () => {
    expect(prov).toContain("p.empresa_id = $1");
    expect(prov).not.toMatch(/UPDATE compras|INSERT INTO compras|DELETE FROM/);
  });
  it("las rutas están registradas y no cambian el POST existente", () => {
    expect(app).toContain("rutasCentralProveedores");
    expect(app).toContain("rutasCentralGastos");
    expect(leer("./rutas/central-productos.ts")).toContain('app.post("/central/proveedores"');
  });
  it("las páginas están en el menú y en el menú de Lite", () => {
    expect(admin).toContain('id: "proveedores"');
    expect(admin).toContain('id: "gastos"');
    expect(admin).toMatch(/SECCIONES_LITE = new Set\([^)]*"proveedores", "gastos"/);
  });
});
