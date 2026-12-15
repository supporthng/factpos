import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("Comprobante predeterminado en la caja", () => {
  const seg = leer("./rutas/central-seguridad.ts");
  const bloque = seg.slice(seg.indexOf('clave: "consumo_ncf_predeterminado"'), seg.indexOf('clave: "cupos_contingencia"'));
  it("la opción existe y viene apagada: nadie cambia si no la enciende", () => {
    expect(bloque).toContain("porDefecto: false");
  });
  it("la caja recibe la opción en su configuración", () => {
    expect(leer("./rutas/turnos.ts")).toContain('consumoNcf: await funcionHabilitada(c.empresaId, "consumo_ncf_predeterminado")');
  });
  it("el orden es: sin comprobante (si está habilitado), luego B02 (si se eligió), y E32 como siempre", () => {
    const c = leer("../../terminal/src/Comprobante.tsx");
    expect(c).toContain('f?.sinComprobante ? "SIN" : f?.consumoNcf ? "B02" : "E32"');
  });
  it("Venta usa el mismo punto de partida al abrir y al terminar cada venta", () => {
    const v = leer("../../terminal/src/Venta.tsx");
    expect(v.match(/tipoInicial\(config\.funciones\)/g)).toHaveLength(2);
    expect(v).not.toContain('config.funciones?.sinComprobante ? "SIN" : "E32"');
  });
});
