import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { calidadCompleta, PUNTOS_CALIDAD } from "./rutas/central-autopaint-entrega.js";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("AutoPaint · entrega y facturación", () => {
  it("el control de calidad pide los cinco puntos", () => {
    expect([...PUNTOS_CALIDAD]).toEqual(["pintura", "brillo", "piezas", "luces", "limpieza"]);
    expect(calidadCompleta(Object.fromEntries(PUNTOS_CALIDAD.map((k) => [k, true])))).toBe(true);
    expect(calidadCompleta({ pintura: true, brillo: true, piezas: true, luces: true, limpieza: false })).toBe(false);
    expect(calidadCompleta({ pintura: true })).toBe(false);
    expect(calidadCompleta(null)).toBe(false);
  });
  const rutas = leer("./rutas/central-autopaint-entrega.ts");
  it("solo se entrega una orden lista, con calidad completa y una factura de la misma empresa", () => {
    expect(rutas).toContain("Solo se cobra y entrega una orden que ya está lista");
    expect(rutas).toContain("Falta completar el control de calidad antes de entregar");
    expect(rutas).toContain("s.empresa_id = $2");
    expect(rutas).toContain("SET etapa = 'ENTREGADO'");
  });
  it("la migración solo agrega columnas a una tabla propia de AutoPaint", () => {
    const sql = leer("../../../db/migrations/0187_autopaint_entrega.sql");
    expect(sql.match(/ALTER TABLE (\w+)/g)).toEqual(["ALTER TABLE ap_ordenes", "ALTER TABLE ap_ordenes", "ALTER TABLE ap_ordenes"]);
  });
  it("la factura de siempre solo gana campos opcionales: sin ellos se comporta igual", () => {
    const f = leer("../../admin/src/paginas/NuevaFactura.tsx");
    expect(f).toContain("precio: l.precio ?? \"\"");
    expect(f).toContain('useState(duplicarDe?.motivoPrecio ?? "")');
    expect(f).toContain("precio?: string");
  });
  it("la pantalla factura con el servicio de AutoPaint y el menú es solo para AUTOPAINT", () => {
    const p = leer("../../admin/src/paginas/AutoPaintEntrega.tsx");
    expect(p).toContain("NuevaFactura");
    expect(p).toContain("/factura");
    expect(p).toContain('SKU_SERVICIO_AUTOPAINT = "AUTOPAINT-SERV"');
    expect(leer("../../admin/src/App.tsx")).toContain('id: "ap-entrega"');
    expect(leer("../../../packages/compartido/src/modulos-por-tipo.ts")).toContain('"ap-entrega": ["AUTOPAINT"]');
    expect(leer("./aplicacion.ts")).toContain("rutasCentralAutopaintEntrega");
  });
});
