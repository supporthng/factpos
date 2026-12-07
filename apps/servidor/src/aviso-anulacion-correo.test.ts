import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { correoAnulacion } from "./correo/plantillas.js";

const leer = (r: string) => readFileSync(join(__dirname, r), "utf8").replace(/\r\n/g, "\n");
const envios = leer("correo/envios.ts");

describe("Correo al anular una factura", () => {
  const marca = { empresa: "Tienda", color: "#0f766e", logo: null };
  const d = {
    sucursal: "Santiago", caja: "Caja 1", comprobante: "E320000000123", numero: 55, cliente: "Ana <Pérez>", total: "1500", motivo: "Cliente devolvió",
    anuladaPor: "Dueño", autorizadoPor: "Dueño", anuladaEn: "2026-12-07T20:00:00Z", fechaFactura: "2026-12-07T19:00:00Z", notaCredito: "E340000000009",
    condicion: "CONTADO", lineas: [{ descripcion: "Ron <Barceló>", cantidad: "2", total: "1500" }],
  };
  it("dice qué factura, quién la anuló, el motivo y la sucursal, y escapa el texto de la base", () => {
    const c = correoAnulacion(marca, d);
    expect(c.asunto).toContain("Factura anulada");
    expect(c.asunto).toContain("E320000000123");
    expect(c.asunto).toContain("Santiago");
    expect(c.html).toContain("Cliente devolvió");
    expect(c.html).toContain("Dueño");
    expect(c.html).toContain("E340000000009");
    expect(c.html).toContain("Ana &lt;Pérez&gt;");
    expect(c.html).not.toContain("Ana <Pérez>");
    expect(c.html).toContain("Ron &lt;Barceló&gt;");
    expect(c.texto).toContain("Motivo: Cliente devolvió");
  });
  it("sin comprobante fiscal usa el número interno", () => {
    expect(correoAnulacion(marca, { ...d, comprobante: null }).asunto).toContain("Nº 55");
  });
  it("sale a los destinatarios de los cierres, una sola vez por anulación, sin las correcciones ni las devoluciones parciales", () => {
    expect(envios).toContain("const envioAnulacion = { ...e, tipo: \"ANULACION\" as const };");
    expect(envios).toContain("n.tipo_documento IN ('E34','ANU') AND NOT n.parcial");
    expect(envios).toContain("a.accion = 'venta.corregir'");
    expect(envios).toContain("c.tipo = 'ANULACION' AND c.clave = n.id::text");
    expect(envios).toContain("ss.correo_propio");
  });
  it("se envía de una vez después de anular, en la sucursal, en la nube y cuando la anulación llega por sincronización", () => {
    for (const f of ["rutas/facturas.ts", "rutas/central-facturas.ts", "sync/anulaciones.ts"]) expect(leer(f)).toContain("m.procesarEnvios()");
    expect(leer("rutas/central-sync.ts")).toContain("llegoAnulacion");
  });
});
