import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(join(__dirname, "../../terminal/src/estilos.css"), "utf8").replace(/\r\n/g, "\n");

describe("Caja: el encabezado no ensancha la pantalla", () => {
  it("la columna de la pantalla de venta nunca crece más que la ventana", () => {
    expect(css).toMatch(/\.pos-hibrido \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/);
  });
  it("los bloques de datos del encabezado ocupan menos margen y la ventana no se puede desplazar de lado", () => {
    expect(css).toContain(".pv-datos > div { display: flex; flex-direction: column; justify-content: center; padding: 0 12px;");
    expect(css).toMatch(/#root \{[^}]*overflow: hidden; overflow: clip; \}/);
  });
});
