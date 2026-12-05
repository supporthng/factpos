import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const leer = (r: string) => readFileSync(join(__dirname, "../../", r), "utf8").replace(/\r\n/g, "\n");
const admin = (f: string) => leer(`admin/src/paginas/${f}`);

describe("Mueblería · pantalla de factura aislada", () => {
  it("solo Mueblería ve la pantalla nueva; los demás siguen con NuevaFactura", () => {
    const sel = admin("NuevaFacturaSegunTipo.tsx");
    expect(sel).toContain('tipo === "MUEBLERIA" ? <NuevaFacturaMueble {...props} /> : <NuevaFactura {...props} />');
    expect(sel).toContain("/central/empresa/tipo-negocio");
  });
  it("Facturas usa el selector para «nueva» y «duplicar»", () => {
    const f = admin("Facturas.tsx");
    expect(f).toContain("if (nueva) return <NuevaFacturaSegunTipo ");
    expect(f).toContain("if (duplicando) return <NuevaFacturaSegunTipo ");
    expect(f).not.toContain("<NuevaFactura ");
  });
  it("NuevaFactura (Comercio y la pantalla del vendedor) no se modificó ni conoce a Mueblería", () => {
    const n = admin("NuevaFactura.tsx");
    expect(n).not.toMatch(/mueble/i);
    expect(n).toContain("export function NuevaFactura(");
    expect(n).toContain("soloEnviar");
  });
  it("la pantalla nueva usa los mismos servicios: cotizar, facturar y enviar a caja como «Por cobrar»", () => {
    const m = admin("NuevaFacturaMueble.tsx");
    expect(m).toContain('"/central/facturas"');
    expect(m).toContain('"/central/por-cobrar"');
    expect(m).toContain("/cotizar");
    expect(m).toContain("/central/mi-turno");
    expect(m).toContain('className="fm"');
  });
  it("los estilos nuevos cuelgan todos de .fm", () => {
    const css = leer("admin/src/estilos.css");
    const bloque = css.slice(css.indexOf("Mueblería · factura en una sola pantalla"));
    const reglas = bloque.split("\n").filter((l) => /^[.@]/.test(l.trim()) && !l.trim().startsWith("@media"));
    expect(reglas.length).toBeGreaterThan(5);
    for (const r of reglas) expect(r.trim().startsWith(".fm") || r.includes(":has(> .fm)")).toBe(true);
  });
});
