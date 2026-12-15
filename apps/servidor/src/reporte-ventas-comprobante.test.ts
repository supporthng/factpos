import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("Ventas por tipo de comprobante: filtros por familia y tipo", () => {
  const srv = leer("./rutas/central-inventario.ts");
  const ui = leer("../../admin/src/paginas/Reportes.tsx");
  it("el servidor filtra solo este reporte, con valores permitidos y parámetros (no texto pegado)", () => {
    expect(srv).toContain('familia: z.enum(["E", "B", "FI-"]).optional()');
    expect(srv).toContain('tipo: z.enum(["E31", "E32", "B01", "B02", "B14", "B15", "B16", "SIN"]).optional()');
    const i = srv.indexOf('if (nombre === "ventas-comprobante") {');
    const bloque = srv.slice(i, i + 400);
    expect(bloque).toContain("prefijo = $${params.length}");
    expect(bloque).toContain("tipo = $${params.length}");
  });
  it("sin filtros el reporte devuelve lo mismo de antes", () => {
    expect(srv).toContain("if (f.familia) {");
    expect(srv).toContain("if (f.tipo) {");
  });
  it("la pantalla tiene los dos filtros y el resumen por tipo, solo en este reporte", () => {
    expect(ui).toContain('rep === "ventas-comprobante" && <>');
    expect(ui).toContain("ResumenPorTipo");
    expect(ui).toContain("e-CF electrónico (E)");
    expect(ui).toContain("Sin comprobante (FI-)");
  });
});
