import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("resumen de la noche (Discoteca)", () => {
  it("solo lee: no escribe nada y excluye lo anulado y lo devuelto", () => {
    const r = leer("./rutas/central-nocturno.ts");
    const i = r.indexOf('"/central/nocturno/resumen"');
    const bloque = r.slice(i, r.indexOf("Comisión de meseros", i));
    expect(bloque).toContain("NOT cl.anulada");
    expect(bloque).toContain("nc.venta_origen_id = v.id");
    expect(bloque).not.toMatch(/INSERT INTO|UPDATE |DELETE FROM/);
  });
  it("la pantalla lo muestra", () => {
    expect(leer("../../admin/src/paginas/Nocturno.tsx")).toContain("Ventas por hora");
  });
});
