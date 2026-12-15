import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("Consumo con CLIENTE GENERICO (sin RNC) hasta RD$250,000", () => {
  const comp = leer("../../terminal/src/Comprobante.tsx");
  const cobro = leer("../../terminal/src/Cobro.tsx");
  const ventas = leer("./rutas/ventas.ts");
  it("la caja ya no exige RNC en consumo menor de RD$250,000, pero sí en los demás comprobantes", () => {
    expect(comp).toContain("export const LIMITE_CONSUMO_SIN_IDENTIFICAR = 250_000;");
    expect(comp).toContain('t === "SIN" ? false : t === "E32" || t === "B02" ? Number(total) >= LIMITE_CONSUMO_SIN_IDENTIFICAR : true');
  });
  it("el cobro usa la regla nueva en validación, ventana de clientes y panel fiscal", () => {
    expect(cobro.match(/exigeDocumento\(/g)!.length).toBeGreaterThanOrEqual(4);
    expect(cobro).not.toContain("requiereDocumento(");
  });
  it("el servidor sigue exigiendo RNC o cédula en crédito fiscal, régimen especial y gubernamental", () => {
    expect(ventas).toContain('["E31", "B01", "B14", "B15"].includes(body.tipoDocumento)');
  });
  it("no se inventa un RNC: el comprador va en blanco en el resumen de consumo", () => {
    const xml = leer("./fiscal/xml.ts");
    expect(xml).toContain('"<Comprador></Comprador>"');
  });
});
