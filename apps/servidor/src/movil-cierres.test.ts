import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { OPCIONES_MOVIL } from "./rutas/central-movil.js";

const cfg = readFileSync(join(__dirname, "../../admin/src/paginas/ConfigMovil.tsx"), "utf8").replace(/\r\n/g, "\n");
const movil = readFileSync(join(__dirname, "./rutas/central-movil.ts"), "utf8").replace(/\r\n/g, "\n");

describe("Celular: Cierres de caja se puede mostrar", () => {
  it("es una opción que el administrador puede activar para el celular", () => {
    expect(OPCIONES_MOVIL).toContain("cierres");
    expect(cfg).toContain('id: "cierres", titulo: "Cierres de caja"');
  });
  it("no cambia lo que ven los clientes que no han configurado nada", () => {
    expect(movil).toContain('const POR_DEFECTO = ["resumen", "productos", "compras", "inventario", "precios", "cxc", "caja", "reportes"];');
  });
});
