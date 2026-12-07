import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const leer = (r: string) => readFileSync(join(__dirname, "../../admin/src", r), "utf8").replace(/\r\n/g, "\n");

describe("Facturas en el celular: tarjetas compactas", () => {
  it("la lista usa el modo tarjetas y la fila de botones ocupa todo el ancho", () => {
    const f = leer("paginas/Facturas.tsx");
    expect(f).toContain('vacio="No hay facturas con este filtro." tarjetas');
    expect(f).toContain('{ titulo: "Acciones", completaMovil: true,');
  });
  it("completaMovil es opcional en Tabla: las demás tablas no cambian", () => {
    const u = leer("ui.tsx");
    expect(u).toContain("completaMovil?: boolean");
    expect(u).toContain('(c.completaMovil ? " completa-movil" : "")');
  });
  it("los estilos nuevos solo rigen en pantallas de celular (≤ 760 px)", () => {
    const css = leer("estilos.css");
    const i = css.indexOf("/* Tablas en tarjetas (celular)");
    const bloque = css.slice(i, css.indexOf("\n}", i));
    expect(bloque).toContain("@media (max-width: 760px)");
    expect(bloque).toContain(".tabla-tarjetas td.completa-movil { grid-column: 1 / -1;");
  });
});
