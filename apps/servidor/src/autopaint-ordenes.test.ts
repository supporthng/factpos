import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { totalesCotizacion, ETAPAS } from "./rutas/central-autopaint-ordenes.js";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("AutoPaint · cotización y órdenes", () => {
  it("el ejemplo de la propuesta: 22,500 + ITBIS 18 % = 26,550", () => {
    expect(totalesCotizacion([6500, 4500, 3000, 5000, 3500], 18)).toEqual({ subtotal: "22500.00", itbis: "4050.00", total: "26550.00" });
  });
  it("redondea el ITBIS a dos decimales y soporta 0 %", () => {
    expect(totalesCotizacion([100.55], 18)).toEqual({ subtotal: "100.55", itbis: "18.10", total: "118.65" });
    expect(totalesCotizacion([1000], 0).total).toBe("1000.00");
  });
  it("las etapas siguen el orden del taller", () => {
    expect([...ETAPAS]).toEqual(["PENDIENTE", "DESABOLLADURA", "PREPARACION", "PINTURA", "TERMINACION", "LISTO", "ENTREGADO"]);
  });
  const rutas = leer("./rutas/central-autopaint-ordenes.ts");
  const sql = leer("../../../db/migrations/0185_autopaint_ordenes.sql");
  it("aprobar crea la orden una sola vez y deja el rastro de etapas", () => {
    expect(rutas).toContain("Esta cotización ya fue respondida");
    expect(rutas).toContain("INSERT INTO ap_ordenes");
    expect(rutas).toContain("INSERT INTO ap_orden_etapas");
    expect(rutas).toContain("FOR UPDATE OF c");
  });
  it("«Entregado» no se marca desde el tablero", () => {
    expect(rutas).toContain("La entrega se registra al cobrar y entregar el vehículo");
  });
  it("todo se filtra por empresa y la migración solo crea tablas propias", () => {
    expect(rutas).toContain("WHERE o.empresa_id = $1");
    expect(sql).not.toMatch(/ALTER TABLE/);
    for (const t of ["ap_cotizaciones", "ap_cotizacion_items", "ap_ordenes", "ap_orden_etapas"]) expect(sql).toContain(`CREATE TABLE IF NOT EXISTS ${t}`);
  });
  it("el menú muestra cotizaciones y tablero solo a AUTOPAINT", () => {
    const app = leer("../../admin/src/App.tsx");
    const porTipo = leer("../../../packages/compartido/src/modulos-por-tipo.ts");
    for (const id of ["ap-cotizaciones", "ap-ordenes"]) { expect(app).toContain(`id: "${id}"`); expect(porTipo).toContain(`"${id}": ["AUTOPAINT"]`); }
    expect(leer("./aplicacion.ts")).toContain("rutasCentralAutopaintOrdenes");
  });
});
