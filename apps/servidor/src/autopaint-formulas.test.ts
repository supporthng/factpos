import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cantidadPreparada } from "./rutas/central-autopaint-formulas.js";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("AutoPaint · fórmulas de color e inicio", () => {
  it("la fórmula del diseño: 1,000 ml = 720 + 190 + 8 + 82; 450 ml gasta lo proporcional", () => {
    expect(cantidadPreparada(720, 1000, 450).toString()).toBe("324");
    expect(cantidadPreparada(190, 1000, 450).toString()).toBe("85.5");
    expect(cantidadPreparada(8, 1000, 450).toString()).toBe("3.6");
    expect(cantidadPreparada(82, 1000, 450).toString()).toBe("36.9");
    const suma = [720, 190, 8, 82].reduce((s, x) => s + Number(cantidadPreparada(x, 1000, 450)), 0);
    expect(suma).toBeCloseTo(450, 3);
  });
  it("redondea a tres decimales y una base distinta también escala", () => {
    expect(cantidadPreparada(1, 3, 1).toString()).toBe("0.333");
    expect(cantidadPreparada(500, 500, 250).toString()).toBe("250");
  });
  const f = leer("./rutas/central-autopaint-formulas.ts");
  const m = leer("./rutas/central-autopaint-materiales.ts");
  it("preparar la mezcla usa el mismo descuento de inventario de los materiales, dentro de una sola transacción", () => {
    expect(f).toContain("consumirMaterial");
    expect(f).toContain("enTransaccion");
    expect(f).toContain("Esa fórmula está desactivada");
    expect(m).toContain("export async function consumirMaterial");
    expect(m).toContain("export async function ordenAbierta");
  });
  it("todo se filtra por la empresa", () => {
    expect(f).toContain("WHERE f.empresa_id = $1");
    expect(f).toContain("FROM productos WHERE id = $1 AND empresa_id = $2");
    expect(leer("./rutas/central-autopaint-inicio.ts")).toContain("WHERE empresa_id = $1");
  });
  it("la migración solo crea tablas propias", () => {
    const sql = leer("../../../db/migrations/0188_autopaint_formulas.sql");
    expect(sql).not.toMatch(/ALTER TABLE/);
    for (const t of ["ap_formulas", "ap_formula_componentes"]) expect(sql).toContain(`CREATE TABLE IF NOT EXISTS ${t}`);
  });
  it("el inicio y las fórmulas están en el menú solo para AUTOPAINT", () => {
    const app = leer("../../admin/src/App.tsx");
    const porTipo = leer("../../../packages/compartido/src/modulos-por-tipo.ts");
    for (const id of ["ap-inicio", "ap-formulas"]) { expect(app).toContain(`id: "${id}"`); expect(porTipo).toContain(`"${id}": ["AUTOPAINT"]`); }
    const a = leer("./aplicacion.ts");
    expect(a).toContain("rutasCentralAutopaintFormulas");
    expect(a).toContain("rutasCentralAutopaintInicio");
  });
});
