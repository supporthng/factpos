import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("tragos en ml y botellas abiertas (Discoteca)", () => {
  it("la migración solo crea tablas nuevas y no toca el inventario", () => {
    const m = leer("../../../db/migrations/0204_nocturno_recetas_ml.sql");
    for (const t of ["disco_recetas", "disco_receta_items", "disco_conteo_ml"]) expect(m).toContain(`CREATE TABLE ${t}`);
    expect(m).not.toMatch(/ALTER TABLE (productos|presentaciones|existencias)|DROP |DELETE FROM/i);
  });
  it("exige el volumen de la botella en la ficha y compara consumo teórico contra el conteo", () => {
    const r = leer("./rutas/central-nocturno.ts");
    expect(r).toContain("no tiene el volumen de la botella (ml) en su ficha");
    expect(r).toContain("/central/nocturno/consumo-ml");
    expect(r).toContain("apertura");
    expect(r).toContain("NOT EXISTS (SELECT 1 FROM ventas nc WHERE nc.venta_origen_id = v.id)"); // lo devuelto no cuenta
    expect(leer("../../admin/src/paginas/Nocturno.tsx")).toContain("Tragos (ml)");
  });
});
