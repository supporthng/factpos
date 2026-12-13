import { describe, it, expect, vi, beforeEach } from "vitest";

// Con cualquier plan que no sea «Emprendedores» (o sin licencia, o si la licencia falla) FactPOS Lite no hace nada:
// ni consultas a la base, ni bloqueos, ni cambios en lo que ya existe.
const licencia = vi.hoisted(() => ({ plan: null as string | null, falla: false }));
vi.mock("./licencia/cliente.js", () => ({
  estadoLicencia: async () => {
    if (licencia.falla) throw new Error("sin licencia");
    return { datos: licencia.plan === null ? null : { plan: licencia.plan } };
  },
}));

import { verificarCupoEcf, verificarCupoUsuario, usoEmprendedores } from "./licencia/emprendedores.js";

const conteo = (n: number) => {
  const query = vi.fn(async () => ({ rows: [{ n }], rowCount: n }));
  return { c: { query } as never, query };
};

beforeEach(() => { licencia.plan = null; licencia.falla = false; });

describe("FactPOS Lite no afecta a los otros planes", () => {
  for (const plan of [null, "", "Comercio", "Profesional", "Emprendedores Plus"]) {
    it(`plan ${JSON.stringify(plan)}: no consulta ni bloquea nada`, async () => {
      licencia.plan = plan;
      const { c, query } = conteo(9999);
      await expect(verificarCupoEcf(c, "E31")).resolves.toBeUndefined();
      await expect(verificarCupoEcf(c, "E32")).resolves.toBeUndefined();
      await expect(verificarCupoUsuario(c, "empresa-1", { rolId: "rol-admin" })).resolves.toBeUndefined();
      expect(await usoEmprendedores()).toBeNull();
      expect(query).not.toHaveBeenCalled();
    });
  }

  it("si la licencia falla no se bloquea nada y se factura como siempre", async () => {
    licencia.falla = true;
    const { c, query } = conteo(9999);
    await expect(verificarCupoEcf(c, "E31")).resolves.toBeUndefined();
    await expect(verificarCupoUsuario(c, "empresa-1")).resolves.toBeUndefined();
    expect(query).not.toHaveBeenCalled();
  });
});

describe("FactPOS Lite con el plan Emprendedores", () => {
  it("deja emitir hasta el comprobante 250 y bloquea el siguiente", async () => {
    licencia.plan = "Emprendedores";
    await expect(verificarCupoEcf(conteo(249).c, "E32")).resolves.toBeUndefined();
    await expect(verificarCupoEcf(conteo(250).c, "E32")).rejects.toThrow(/250 comprobantes/);
  });
  it("las notas de crédito (E34) nunca se bloquean, aunque ya se llegó al tope", async () => {
    licencia.plan = "Emprendedores";
    const { c, query } = conteo(500);
    await expect(verificarCupoEcf(c, "E34")).resolves.toBeUndefined();
    expect(query).not.toHaveBeenCalled();
  });
  it("no deja pasar de 3 usuarios", async () => {
    licencia.plan = "Emprendedores";
    await expect(verificarCupoUsuario(conteo(2).c, "empresa-1")).resolves.toBeUndefined();
    await expect(verificarCupoUsuario(conteo(3).c, "empresa-1")).rejects.toThrow(/3 usuarios/);
  });
});

describe("FactPOS Lite comprado en Onetech", () => {
  it("reconoce «Emprendedores» puesto a mano y «Onetech Emprendedores» de la venta en línea, y nada más", async () => {
    const { esNombreEmprendedores } = await import("./licencia/emprendedores.js");
    for (const n of ["Emprendedores", "emprendedores", "Onetech Emprendedores", " ONETECH emprendedores "]) expect(esNombreEmprendedores(n)).toBe(true);
    for (const n of [null, "", "Onetech Básico", "Onetech Pro", "Emprendedores Plus", "Onetech Emprendedores Plus"]) expect(esNombreEmprendedores(n)).toBe(false);
  });
});
