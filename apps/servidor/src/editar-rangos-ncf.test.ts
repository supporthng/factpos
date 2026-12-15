import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("Editar rangos NCF (serie B)", () => {
  const rutas = leer("./rutas/central-fiscal.ts");
  const bloque = rutas.slice(rutas.indexOf('app.patch("/central/fiscal/ncf/rangos/:id"'), rutas.indexOf('app.patch("/central/fiscal/ncf/rangos/:id/estado"'));
  const pagina = leer("../../admin/src/paginas/Fiscal.tsx");

  it("existe la ruta de edición y la de estado sigue igual", () => {
    expect(bloque.length).toBeGreaterThan(500);
    expect(rutas).toContain('app.patch("/central/fiscal/ncf/rangos/:id/estado"');
  });
  it("protege los números ya usados", () => {
    expect(bloque).toContain("el inicio no se puede cambiar");
    expect(bloque).toContain("por debajo del último número usado");
    expect(bloque).toContain("no puede retroceder");
    expect(bloque).toContain("FOR UPDATE OF r");
  });
  it("revisa superposición excluyendo el propio rango y filtra por empresa", () => {
    expect(bloque).toContain("r.id<>$5");
    expect(bloque).toContain("s.empresa_id=$2");
  });
  it("no toca las secuencias e-CF", () => {
    expect(bloque).not.toMatch(/ecf|e-CF_secuencias|rpt_ecf/i);
  });
  it("la lista devuelve restantes y vigente (la pantalla los usa)", () => {
    expect(rutas).toContain("AS restantes");
    expect(rutas).toContain("AS vigente");
  });
  it("la pantalla tiene Editar y llama a la ruta nueva", () => {
    expect(pagina).toContain("EditarRangoNcf");
    expect(pagina).toContain("`/central/fiscal/ncf/rangos/${rango.id}`");
  });
});
