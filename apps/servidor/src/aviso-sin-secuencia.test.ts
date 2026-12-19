import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("Caja: aviso claro cuando falta la secuencia del comprobante", () => {
  const comp = leer("../../terminal/src/Comprobante.tsx");
  const cobro = leer("../../terminal/src/Cobro.tsx");
  it("reconoce los dos mensajes reales del servidor", () => {
    const emitir = leer("./fiscal/emitir.ts");
    const numeracion = leer("./fiscal/numeracion-modalidades.ts");
    expect(emitir).toContain("No hay secuencias e-NCF ${tipo} disponibles");
    expect(numeracion).toContain("No hay rango ${tipo} vigente y disponible");
    expect(comp).toContain("/No hay secuencias e-NCF|No hay rango [BE]\\d{2} vigente/");
  });
  it("ofrece el equivalente: consumo con consumo y crédito fiscal con crédito fiscal", () => {
    expect(comp).toContain('t === "E32" ? ["B02"] : t === "B02" ? ["E32"] : t === "E31" ? ["B01"] : t === "B01" ? ["E31"] : []');
  });
  it("el bloqueo se mantiene: no se cobra como factura interna por su cuenta", () => {
    expect(cobro).toContain("disabled={!!error || enviando}");
    expect(cobro).not.toMatch(/onTipo\("SIN"\)/);
  });
  it("el aviso usa el cambio de comprobante que ya existe", () => {
    expect(cobro).toContain("elegirTipo(t)");
    expect(cobro).toContain("sinSecuencia(msg)");
  });
});
