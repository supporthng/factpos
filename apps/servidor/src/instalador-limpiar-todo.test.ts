import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (r: string) => readFileSync(new URL(`../../../${r}`, import.meta.url));

describe("desinstalador total de los Fact", () => {
  const ps1 = leer("instalador/desinstalar-todo.ps1");
  const texto = ps1.toString("utf8");

  it("lleva BOM UTF-8 (Windows PowerShell 5 lee bien los acentos)", () => {
    expect([...ps1.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });
  it("solo borra lo que se llama FactPOS, FactHome o FactServi", () => {
    expect(texto).toContain("Fact(POS|Home|Servi)");
    expect(texto).toMatch(/function EsNuestro/);
    expect(texto).toMatch(/function Quitar\(\$ruta\) \{\s*if \(-not \(EsNuestro \$ruta\)\) \{ return \}/);
  });
  it("si hay «Acceso denegado» toma posesión de la carpeta y reintenta (la carpeta de datos de PostgreSQL)", () => {
    expect(texto).toContain("takeown.exe");
    expect(texto).toContain("*S-1-5-32-544:(OI)(CI)F"); // grupo Administradores, en cualquier idioma de Windows
    expect(texto).toMatch(/rd \/s \/q/);
  });
  it("no toca un PostgreSQL general (postgresql-16) ni Node", () => {
    expect(texto).not.toMatch(/Stop-Service -Name "postgresql-16"|sc\.exe delete postgresql/i);
    expect(texto).not.toMatch(/Remove-Item[^\n]*nodejs/i);
  });
  it("del PostgreSQL general solo borra la base y el usuario «factpos», sin quitar el servicio", () => {
    expect(texto).toContain("DROP DATABASE factpos WITH (FORCE)");
    expect(texto).toContain("DROP ROLE IF EXISTS factpos");
    expect(texto).toMatch(/WriteAllBytes\(\$hba, \$original\)/);   // pg_hba.conf se restaura siempre
    expect(texto).not.toMatch(/DROP DATABASE (?!factpos)/);
  });
  it("se empaqueta como FactPOS-Limpiar-Todo.exe y los flujos lo publican", () => {
    expect(readFileSync(new URL("../../../scripts/empaquetar.mjs", import.meta.url), "utf8")).toContain("FactPOS-Limpiar-Todo.exe");
    expect(leer("instalador/setup/LimpiarTodo.nsi").toString("utf8")).toContain("desinstalar-todo.ps1");
    expect(readFileSync(new URL("../../../.github/workflows/paquete.yml", import.meta.url), "utf8")).toContain("FactPOS-*Limpiar*.exe");
  });
});
