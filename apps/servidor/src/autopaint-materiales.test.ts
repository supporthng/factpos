import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rentabilidad } from "./rutas/central-autopaint-materiales.js";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("AutoPaint · materiales y rentabilidad", () => {
  it("el ejemplo de la propuesta: ingreso 45,000 y costo 26,000 dan beneficio 19,000 y margen 42.22 %", () => {
    expect(rentabilidad(45000, 12500, 8000, 3500, 2000)).toEqual({ costo: "26000.00", beneficio: "19000.00", margen: "42.22" });
  });
  it("sin ingreso no divide entre cero y una pérdida da margen negativo", () => {
    expect(rentabilidad(0, 100, 0, 0, 0).margen).toBe("0.00");
    expect(rentabilidad(1000, 1500, 0, 0, 0)).toEqual({ costo: "1500.00", beneficio: "-500.00", margen: "-50.00" });
  });
  const rutas = leer("./rutas/central-autopaint-materiales.ts");
  const sql = leer("../../../db/migrations/0186_autopaint_materiales.sql");
  it("el material sale del inventario como consumo interno, con existencia suficiente y al costo del momento", () => {
    expect(rutas).toContain('tipo: "CONSUMO_INTERNO"');
    expect(rutas).toContain("crearAjuste");
    expect(rutas).toContain("No hay existencia suficiente en el inventario");
    expect(rutas).toContain("costo_unitario");
  });
  it("todo se filtra por la empresa y no se registra en una orden entregada", () => {
    expect(rutas).toContain("WHERE o.id = $1 AND o.empresa_id = $2");
    expect(rutas).toContain("La orden ya fue entregada");
    expect(rutas).toContain("FROM productos WHERE id = $1 AND empresa_id = $2");
  });
  it("la migración solo crea tablas propias", () => {
    expect(sql).not.toMatch(/ALTER TABLE/);
    for (const t of ["ap_orden_materiales", "ap_orden_costos"]) expect(sql).toContain(`CREATE TABLE IF NOT EXISTS ${t}`);
  });
  it("el menú las muestra solo a AUTOPAINT", () => {
    const app = leer("../../admin/src/App.tsx");
    const porTipo = leer("../../../packages/compartido/src/modulos-por-tipo.ts");
    for (const id of ["ap-materiales", "ap-rentabilidad"]) { expect(app).toContain(`id: "${id}"`); expect(porTipo).toContain(`"${id}": ["AUTOPAINT"]`); }
    expect(leer("./aplicacion.ts")).toContain("rutasCentralAutopaintMateriales");
  });
});
