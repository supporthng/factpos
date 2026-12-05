import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const portal = readFileSync(join(__dirname, "../../admin/src/paginas/Portal.tsx"), "utf8").replace(/\r\n/g, "\n");
const edic = readFileSync(join(__dirname, "../../../packages/compartido/src/ediciones.ts"), "utf8").replace(/\r\n/g, "\n");

describe("Portal: Mueblería ya no se ofrece a clientes nuevos", () => {
  it("los dos selectores de edición usan la lista filtrada", () => {
    expect(portal).toContain('const EDICIONES_OCULTAS: string[] = ["MUEBLERIA"];');
    expect(portal).toContain("edicionesElegibles(c.edicion)");
    expect(portal).toContain("edicionesElegibles(dat.edicion)");
    expect(portal).not.toContain("EDICIONES.map");
  });
  it("quien ya la tiene la sigue viendo (no se rompe a los clientes actuales)", () => {
    expect(portal).toContain("|| x.id === actual");
  });
  it("la edición sigue definida: licencias, validaciones e instalaciones existentes no cambian", () => {
    expect(edic).toContain('id: "MUEBLERIA"');
  });
});
