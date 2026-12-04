import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { variantesCodigoBarra } from "@factpos/compartido";

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8").replace(/\r\n/g, "\n");

// Mueblería: el código de barras (propio del negocio) puede tener desde 4 dígitos; los demás tipos siguen desde 6.
describe("código corto en mueblería", () => {
  const tsx = leer("../../admin/src/paginas/Productos.tsx");
  it("la pantalla pide 4 dígitos solo en mueblería y 6 en los demás", () => {
    expect(tsx).toMatch(/const minDigitosCodigo = \(tipo: string\) => \(tipo === "MUEBLERIA" \? 4 : 6\);/);
    expect(tsx).not.toMatch(/\\d\{6,14\}/);
    expect(tsx.match(/codigoValido\(/g)?.length).toBe(3); // definición + ficha + producto rápido
  });
  it("la consulta del código acepta desde 4 dígitos y no busca en el catálogo público los de menos de 6", () => {
    const ts = leer("./rutas/central-productos.ts");
    expect(ts).toMatch(/\^\\d\{4,14\}\$/);
    expect(ts).toMatch(/codigo\.length < 6\) return \{ existe: false, sugerencia: null \}/);
  });
  it("la caja encuentra un código corto tal cual lo escribieron", () => {
    expect(variantesCodigoBarra("1001")[0]).toBe("1001");
    expect(variantesCodigoBarra("1001")).toEqual(["1001"]);
  });
});
