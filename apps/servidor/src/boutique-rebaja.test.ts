import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { permisoDeRuta } from "./sesion.js";

describe("rebaja de liquidación de la boutique", () => {
  it("pide el permiso de precios y ofertas (crea una oferta), no solo el de inventario", () => {
    expect(permisoDeRuta("POST", "/central/ofertas/rebaja-modelos")).toBe("admin.precios");
  });

  it("crea una oferta de porcentaje normal cubriendo las tallas y colores activos de los modelos", () => {
    const f = readFileSync(new URL("./rutas/central-boutique.ts", import.meta.url), "utf8");
    expect(f).toContain('"/central/ofertas/rebaja-modelos"');
    expect(f).toContain("'PORCENTAJE'");
    expect(f).toMatch(/INSERT INTO oferta_alcance \(id, oferta_id, producto_id\)/);
    expect(f).toContain("await exigirBoutique(e)"); // solo con el módulo de boutique encendido
  });

  it("la lista de «sin movimiento» y la rebaja usan la misma consulta", () => {
    const f = readFileSync(new URL("./rutas/central-boutique.ts", import.meta.url), "utf8");
    expect(f.match(/modelosSinMovimiento\(/g)!.length).toBeGreaterThanOrEqual(3); // definición + lista + rebaja
  });
});
