import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8").replace(/\r\n/g, "\n");

// FactPOS Lite no tiene un instalador distinto: usa el de «Mono Caja» (una sola PC con servidor, caja y administración).
// El plan Emprendedores de la licencia es lo que limita las funciones. Esto solo lo muestra en el catálogo de instaladores del portal.
describe("catálogo de instaladores: FactPOS Lite", () => {
  const portal = leer("./licencia/portal.ts");
  it("aparece en el catálogo, justo después del instalador de Caja", () => {
    expect(portal).toContain('{ id: "lite", titulo: "Instalador de FactPOS Lite"');
    expect(portal.indexOf('{ id: "caja"')).toBeLessThan(portal.indexOf('{ id: "lite"'));
    expect(portal.indexOf('{ id: "lite"')).toBeLessThan(portal.indexOf('{ id: "admin-windows"'));
  });
  it("descarga el instalador Mono Caja (una sola PC) y no cambia los de siempre", () => {
    expect(portal).toContain('const a = c.id === "lite" ? v?.unaPc : v?.[c.id];');
    expect(portal).toContain('const a = id === "lite" ? v?.unaPc : v?.[id];');
    expect(portal).toContain('if (c.id === "setup" || c.id === "caja" || c.id === "lite") {');
  });
  it("el instalador completo y el de Caja siguen buscando el suyo", () => {
    expect(portal).toContain("FactPOS-Setup(-.*)?\\.exe");
    expect(portal).toContain("FactPOS-Caja-Setup(-.*)?\\.exe");
  });
});
