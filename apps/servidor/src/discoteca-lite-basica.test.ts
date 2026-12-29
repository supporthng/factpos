import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (r: string) => readFileSync(new URL(`../../../${r}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("Discoteca Lite: solo lo básico de la discoteca", () => {
  const n = leer("apps/admin/src/paginas/Nocturno.tsx");
  it("en Lite solo se ven pulseras y botellas guardadas", () => {
    expect(n).toContain('const PESTANAS_LITE: readonly string[] = ["pulseras", "botellas"];');
    expect(n).toContain('api<{ soloConsulta?: boolean }>("/central/movil")');
    expect(n).toContain("lite === false || PESTANAS_LITE.includes(id)");   // la versión completa ve todas las pestañas
  });
  it("reservas, puerta, entradas, promotores, comisión, tragos en ml y resumen quedan fuera de Lite", () => {
    const i = n.indexOf("const PESTANAS_LITE");
    const linea = n.slice(i, n.indexOf("\n", i));
    for (const fuera of ["reservas", "puerta", "qr", "entradas", "promotores", "comisiones", "ml", "resumen"]) expect(linea).not.toContain(`"${fuera}"`);
  });
  it("el portal reconoce la edición Discoteca de Onetech", () => {
    expect(leer("apps/servidor/src/licencia/precios-onetech.ts")).toContain('DISCOTECA: "discoteca"');
  });
});
