import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

// FactPOS Discoteca Lite = plan Emprendedores + edición Discoteca. Solo cambia el tope de usuarios; Lite normal queda igual.
const lic = vi.hoisted(() => ({ plan: null as string | null, edicion: undefined as string | undefined }));
vi.mock("./licencia/cliente.js", () => ({
  estadoLicencia: async () => ({ datos: lic.plan === null ? null : { plan: lic.plan, edicion: lic.edicion } }),
}));

import { LIMITES_DISCOTECA_LITE, LIMITES_EMPRENDEDORES, esDiscotecaLite, verificarCupoUsuario } from "./licencia/emprendedores.js";

const conteo = (n: number) => ({ query: vi.fn(async () => ({ rows: [{ n }], rowCount: 0 })) }) as never;
beforeEach(() => { lic.plan = null; lic.edicion = undefined; });

describe("FactPOS Discoteca Lite", () => {
  it("Lite normal sigue con 3 usuarios y el mismo mensaje", async () => {
    lic.plan = "Emprendedores";
    expect(await esDiscotecaLite()).toBe(false);
    await expect(verificarCupoUsuario(conteo(3), "e1")).rejects.toThrow("permite 3 usuarios (un administrador y 2 más)");
    await expect(verificarCupoUsuario(conteo(2), "e1")).resolves.toBeUndefined();
  });
  it("Lite con otra edición tampoco cambia", async () => {
    lic.plan = "Emprendedores"; lic.edicion = "FARMACIA";
    expect(await esDiscotecaLite()).toBe(false);
    await expect(verificarCupoUsuario(conteo(3), "e1")).rejects.toThrow();
  });
  it("Discoteca Lite permite más usuarios (meseras, barra, puerta) y los mismos e-CF", async () => {
    lic.plan = "Onetech Emprendedores"; lic.edicion = "DISCOTECA";
    expect(await esDiscotecaLite()).toBe(true);
    expect(LIMITES_DISCOTECA_LITE.ecfMes).toBe(LIMITES_EMPRENDEDORES.ecfMes);
    await expect(verificarCupoUsuario(conteo(9), "e1")).resolves.toBeUndefined();
    await expect(verificarCupoUsuario(conteo(10), "e1")).rejects.toThrow("permite 10 usuarios");
  });
  it("sin plan Emprendedores la edición Discoteca no cambia nada", async () => {
    lic.plan = "Comercio"; lic.edicion = "DISCOTECA";
    expect(await esDiscotecaLite()).toBe(false);
    await expect(verificarCupoUsuario(conteo(999), "e1")).resolves.toBeUndefined();
  });
  it("el menú Lite agrega la discoteca, sucursales/terminales y equipos solo si hay módulo Discoteca", () => {
    const app = readFileSync(new URL("../../admin/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain('new Set(["nocturno", "sucursales", "equipos"])');
    expect(app).toContain('!!modulos?.includes("NOCTURNO") && SECCIONES_LITE_NOCTURNO.has(s.id)');
  });
});
