import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { permisoDeRuta } from "./sesion.js";

const empresas = readFileSync(join(__dirname, "rutas/central-empresas.ts"), "utf8");

describe("Cambiar de empresa con un rol que no es administrador completo (Encargado)", () => {
  it("el selector de la barra superior no exige permiso especial", () => {
    expect(permisoDeRuta("POST", "/central/empresas/cambiar")).toBeNull();
    expect(permisoDeRuta("GET", "/central/empresas")).toBeNull();
  });
  it("el resto de la gestión de empresas sigue siendo solo del administrador principal", () => {
    expect(permisoDeRuta("POST", "/central/empresas")).toBe("*");
    expect(permisoDeRuta("POST", "/central/empresas/copiar-catalogo")).toBe("*");
    expect(permisoDeRuta("POST", "/central/empresas/copiar-ajustes")).toBe("*");
  });
  it("la ruta sigue entregando solo la sesión del mismo usuario en una empresa de su grupo con acceso a la administración", () => {
    expect(empresas).toContain("lower(u.usuario) = lower($3)");
    expect(empresas).toContain("COALESCE(e.grupo_id, e.id) = $2");
    expect(empresas).toContain("if (!puedeAdministrar(u.permisos))");
  });
});
