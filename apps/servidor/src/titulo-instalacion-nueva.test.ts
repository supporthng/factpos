import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (r: string) => readFileSync(new URL(`../../../${r}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("título de la ventana en una instalación nueva", () => {
  it("la configuración inicial olvida el rubro recordado de una instalación anterior", () => {
    const app = leer("apps/admin/src/App.tsx");
    const i = app.indexOf("function PrimerUso");
    expect(i).toBeGreaterThan(0);
    expect(app.slice(i, i + 1800)).toContain("olvidarTipoRecordado()");
    const t = leer("apps/admin/src/titulo.ts");
    expect(t).toContain("export function olvidarTipoRecordado");
    expect(t).toContain("localStorage.removeItem(CLAVE)");
  });
});
