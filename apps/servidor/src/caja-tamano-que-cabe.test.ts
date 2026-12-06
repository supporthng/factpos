import { describe, it, expect, beforeEach } from "vitest";
import { tamanoCabe, tamanoEfectivo } from "../../terminal/src/escala";

const g = globalThis as unknown as { window: { innerWidth: number; innerHeight: number }; localStorage: { getItem: (k: string) => string | null } };
let guardado: string | null = null;
const pantalla = (w: number, h: number) => { g.window = { innerWidth: w, innerHeight: h }; };

beforeEach(() => {
  guardado = null;
  g.localStorage = { getItem: () => guardado };
});

describe("Caja: solo se ofrecen los tamaños que caben en la pantalla", () => {
  it("«Automático», «Compacto» y «Muy compacto» caben siempre", () => {
    pantalla(1024, 600);
    expect(tamanoCabe("normal")).toBe(true);
    expect(tamanoCabe("pequeno")).toBe(true);
    expect(tamanoCabe("muy-pequeno")).toBe(true);
  });
  it("en una pantalla de 1366 × 768 «Grande» cabe y «Muy grande» no", () => {
    pantalla(1366, 768);
    expect(tamanoCabe("grande")).toBe(true);
    expect(tamanoCabe("muy-grande")).toBe(false);
  });
  it("en Full HD y mayores «Muy grande» sí cabe", () => {
    pantalla(1920, 1080);
    expect(tamanoCabe("muy-grande")).toBe(true);
    pantalla(3840, 2160);
    expect(tamanoCabe("muy-grande")).toBe(true);
  });
  it("una caja que ya tenía guardado un tamaño que no cabe vuelve a «Automático»", () => {
    pantalla(1366, 768);
    guardado = "muy-grande";
    expect(tamanoEfectivo()).toBe("normal");
    guardado = "grande";
    expect(tamanoEfectivo()).toBe("grande");
  });
});
