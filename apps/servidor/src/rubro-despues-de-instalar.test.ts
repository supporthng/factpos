import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (r: string) => readFileSync(new URL(`../../../${r}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

// Dos instaladores (general y Lite) que no preguntan el rubro: se elige después, en la Administración, y la licencia lo confirma.
describe("rubro después de instalar", () => {
  const nsi = leer("instalador/setup/FactPOS.nsi");
  const empaquetar = leer("scripts/empaquetar.mjs");
  it("el instalador general y Lite no preguntan el rubro ni las funciones adicionales", () => {
    expect(nsi).toMatch(/Function PaginaNegocio\n!ifdef SIN_RUBRO\n[^\n]*\n  Abort\n!endif/);
    expect(nsi).toMatch(/Function PaginaModulos\n!ifdef SIN_RUBRO\n  Abort\n!endif/);
    expect(empaquetar).toContain('`-DSALIDA=${setup}`, "-DSIN_RUBRO=1"');
    expect(empaquetar).toContain('"-DUNA_PC=1", "-DSIN_RUBRO=1"');
  });
  it("ya no se arma un instalador por edición", () => {
    expect(empaquetar).not.toContain("EDICIONES.map");
    expect(empaquetar).not.toContain("-DNEGOCIO_FIJO=${ed.tipoNegocio}");
    expect(empaquetar).not.toContain("Individual-Muebleria"); // Mueblería es de FactHome
  });
  it("el rubro se elige en la Administración solo mientras el equipo está en prueba (la licencia manda)", () => {
    const s = leer("apps/servidor/src/rutas/central-productos.ts");
    expect(s).toContain('app.get("/central/empresa/rubro"');
    expect(s).toContain('app.put("/central/empresa/rubro"');
    expect(s).toContain('String(e.estado).startsWith("PRUEBA")');
    expect(s).toContain("ya tiene licencia");
    expect(s).toContain('e.id !== "MUEBLERIA" || actual?.id === "MUEBLERIA"');
    expect(leer("apps/admin/src/paginas/DatosEmpresa.tsx")).toContain("Aplicar rubro");
  });
  it("el portal ya no ofrece instaladores por edición: solo el general y Lite (Mono Caja)", () => {
    const portal = leer("apps/servidor/src/licencia/portal.ts");
    expect(portal).toContain("ediciones: {} as Record<string");
    expect(portal).not.toContain("v?.ediciones?.[ed]");
    expect(portal).toContain("/^FactPOS-MonoCaja-Setup(-.*)?\\.exe$/i");
    expect(portal).toContain('["lite", "monocaja", "unapc"]');
  });
});

describe("instalador: PostgreSQL viejo que no responde", () => {
  const ps = leer("instalador/instalar-servidor.ps1");
  it("si no se puede usar el PostgreSQL viejo, instala el propio de FactPOS en un puerto libre", () => {
    const i = ps.indexOf("$pgPropio = AsegurarPuertoPropio $pgPropio");
    expect(i).toBeGreaterThan(0);
    const bloque = ps.slice(i, i + 900);
    expect(bloque).toContain("catch");
    expect(bloque).toContain("$PuertoPostgres = 0");
    expect(bloque).toContain("InstalarPostgresIncluido");
  });
});
