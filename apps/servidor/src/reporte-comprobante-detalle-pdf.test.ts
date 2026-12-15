import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("Facturas por tipo de comprobante (detalle) y exportar a PDF", () => {
  const srv = leer("./rutas/central-inventario.ts");
  const i = srv.indexOf('if (nombre === "ventas-comprobante-detalle") {');
  const bloque = srv.slice(i, i + 3200);
  const ui = leer("../../admin/src/paginas/Reportes.tsx");
  const imp = leer("../../admin/src/impresion.ts");

  it("el detalle muestra comprobante, cliente, RNC o cédula, montos y estado", () => {
    expect(bloque).toContain("COALESCE(ed.encf, v.numero_documento) AS comprobante");
    expect(bloque).toContain("COALESCE(cl.nombre, 'CLIENTE GENERICO') AS cliente");
    expect(bloque).toContain("AS rnc_cedula");
    expect(bloque).toContain("AS estado");
  });
  it("filtra por empresa, sucursales permitidas, fechas, familia y tipo con parámetros", () => {
    expect(bloque).toContain("s.empresa_id = $1");
    expect(bloque).toContain("sucursalesDe(req)");
    expect(bloque).toContain("= $${ps.length}");
    expect(bloque).not.toMatch(/\$\{f\.(familia|tipo|desde|hasta)\}/);
  });
  it("solo lee: no escribe en la base", () => {
    expect(bloque).not.toMatch(/INSERT|UPDATE |DELETE/);
  });
  it("todos los reportes tienen botón Exportar a PDF, y las anuladas no suman", () => {
    expect(ui).toContain("Exportar a PDF");
    expect(ui).toContain("imprimirReporte");
    expect(ui).toContain('f.estado !== "Anulada"');
    expect(imp).toContain("export async function imprimirReporte");
    expect(imp).toContain("size: letter landscape");
  });
  it("el RNC y el comprobante no se formatean como números", () => {
    expect(ui).toContain("/rnc|cedula|documento|comprobante/.test(c)");
  });
});
