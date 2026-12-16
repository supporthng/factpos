import { describe, expect, it } from "vitest";
import { esAutoPaint, esFarmacia, esMuebleria, esNegocioDeMesas, TIPOS_NEGOCIO } from "./tipo-negocio.js";

describe("tipo de negocio", () => {
  it("los de mesas usan cuentas abiertas; la tienda y la mueblería no", () => {
    for (const t of ["RESTAURANTE", "BAR", "DISCOTECA", "COMIDA_RAPIDA"]) expect(esNegocioDeMesas(t)).toBe(true);
    for (const t of ["TIENDA", "MUEBLERIA", "", null, undefined]) expect(esNegocioDeMesas(t)).toBe(false);
  });
  it("solo MUEBLERIA es mueblería", () => {
    expect(esMuebleria("MUEBLERIA")).toBe(true);
    expect(esMuebleria("TIENDA")).toBe(false);
    expect(TIPOS_NEGOCIO).toContain("MUEBLERIA");
  });
  it("solo FARMACIA es farmacia y no usa mesas", () => {
    expect(esFarmacia("FARMACIA")).toBe(true);
    expect(esFarmacia("TIENDA")).toBe(false);
    expect(esNegocioDeMesas("FARMACIA")).toBe(false);
  });
  it("solo AUTOPAINT es AutoPaint y no usa mesas", () => {
    expect(esAutoPaint("AUTOPAINT")).toBe(true);
    for (const t of ["TIENDA", "MUEBLERIA", "FARMACIA", "TALLER", "", null, undefined]) expect(esAutoPaint(t)).toBe(false);
    expect(esNegocioDeMesas("AUTOPAINT")).toBe(false);
    expect(TIPOS_NEGOCIO).toContain("AUTOPAINT");
  });
});
