import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MODULOS_EMPRESA } from "@factpos/compartido";

const ps1 = readFileSync(new URL("../../../instalador/instalar-servidor.ps1", import.meta.url), "utf8");

describe("instalador: funciones adicionales", () => {
  it("acepta todos los módulos que existen (si no, falla 'Función adicional no válida')", () => {
    const linea = ps1.split("\n").find((l) => l.includes("Función adicional no válida")) ?? "";
    for (const m of MODULOS_EMPRESA) expect(linea, `falta ${m} en instalar-servidor.ps1`).toContain(`"${m}"`);
  });
});
