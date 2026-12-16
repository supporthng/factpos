import { describe, expect, it } from "vitest";
import { puedePasarEtapa, repartirSeguro, tieneModulo } from "./index.js";

describe("taller", () => {
  it("TALLER es un módulo que se enciende aparte", () => {
    expect(tieneModulo("TALLER", "TIENDA")).toBe(false);
    expect(tieneModulo("TALLER", "TIENDA", ["TALLER"])).toBe(true);
  });
  it("las etapas siguen el orden del taller", () => {
    expect(puedePasarEtapa("RECIBIDO", "COTIZADO")).toBe(true);
    expect(puedePasarEtapa("RECIBIDO", "APROBADO")).toBe(false);
    expect(puedePasarEtapa("COTIZADO", "APROBADO")).toBe(true);
    expect(puedePasarEtapa("APROBADO", "PINTURA")).toBe(true); // se salta la desabolladura si no hace falta
    expect(puedePasarEtapa("PINTURA", "PREPARACION")).toBe(true); // vuelve atrás si hay que corregir
    expect(puedePasarEtapa("PULIDO", "LISTO")).toBe(true);
    expect(puedePasarEtapa("COTIZADO", "PINTURA")).toBe(false); // sin aprobar no se trabaja
    expect(puedePasarEtapa("LISTO", "ENTREGADO")).toBe(false); // se entrega al facturar
    expect(puedePasarEtapa("ENTREGADO", "CANCELADO")).toBe(false);
    expect(puedePasarEtapa("PINTURA", "CANCELADO")).toBe(true);
  });
  it("la aseguradora paga el total menos el deducible, repartido en centavos exactos", () => {
    const r = repartirSeguro([10000, 5000, 3333.33], 5000);
    expect(r.reduce((a, b) => a + b, 0)).toBeCloseTo(13333.33, 2);
    expect(r[0]).toBeGreaterThan(r[1]);
    expect(repartirSeguro([1000], 1500)).toEqual([0]);
    expect(repartirSeguro([1000, 1000], 0)).toEqual([1000, 1000]);
  });
});
