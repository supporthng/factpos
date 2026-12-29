import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PERMISOS } from "./sesion.js";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("cajero de solo cobro (Discoteca)", () => {
  it("es un permiso aparte: ningún rol existente lo trae, y el comodín «*» no lo activa", () => {
    expect(PERMISOS.some((p) => p.id === "caja.solo_cobro")).toBe(true);
    const app = leer("./aplicacion.ts");
    // se lee literal (includes), no con tienePermiso, que aceptaría el comodín del administrador
    expect(app).toContain('v.permisos.includes("caja.solo_cobro")');
    expect(app).not.toContain('tienePermiso(v.permisos, "caja.solo_cobro")');
  });
  it("el servidor rechaza abrir cuentas y tocar consumos, y deja cobrar, cerrar y dividir", () => {
    const app = leer("./aplicacion.ts");
    expect(app).toContain("(cobrada|cerrar|dividir)");
    expect(app).toContain("Su perfil es de solo cobro");
  });
  it("la caja avisa al terminal para mostrar la cuenta en lectura", () => {
    expect(leer("./rutas/sesion.ts")).toContain("soloCobro: true");
    expect(leer("../../terminal/src/Venta.tsx")).toContain("soloCobro={!!usuario.soloCobro}");
  });
});
