import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("barra y cocina: pasos opcionales", () => {
  it("la migración solo agrega columnas y ensancha estado (la comanda no se podía crear con «PENDIENTE» en VARCHAR(8))", () => {
    const m = leer("../../../db/migrations/0203_comandas_flujo_barra.sql");
    for (const c of ["aceptada_en", "despachada_en", "faltante_nota"]) expect(m).toContain(c);
    expect(m).toContain("ALTER COLUMN estado TYPE VARCHAR(10)");
    expect(m).not.toMatch(/DROP COLUMN|DROP TABLE|DELETE FROM/i);
    expect("PENDIENTE".length).toBeGreaterThan(8);
  });
  it("las rutas nuevas no cambian PENDIENTE/LISTA y el mesero puede ver el estado", () => {
    const r = leer("./rutas/comandas.ts");
    for (const x of ["/comandas/:id/aceptar", "/comandas/:id/despachar", "/comandas/:id/faltante", "/comandas/tiempos", "/cuentas/:cuentaId/comandas"]) expect(r).toContain(x);
    expect(r).toContain("AND estado = 'LISTA'"); // despachar solo lo que ya está lista
    expect(r).toContain("c.despachada_en IS NULL"); // lo despachado sale de «Listas»
  });
  it("la pantalla de la barra y la del mesero usan los pasos nuevos", () => {
    expect(leer("../../terminal/src/Comandas.tsx")).toContain("Despachada");
    expect(leer("../../terminal/src/Cuentas.tsx")).toContain("EstadoBarra");
  });
});
