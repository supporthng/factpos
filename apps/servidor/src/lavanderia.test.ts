import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("módulo de lavandería", () => {
  const rutas = leer("./rutas/central-lavanderia.ts");

  it("sin el módulo encendido no responde, y pide su propio permiso", () => {
    expect(rutas).toContain('tieneModulo("LAVANDERIA", r.t, r.m)');
    expect(rutas).toContain('req.url.startsWith("/central/lavanderia")');
    const s = leer("./sesion.ts");
    expect(s).toContain('"admin.lavanderia"');
    expect(s).toContain("/^\\/central\\/lavanderia(\\/|$)/.test(ruta)");
  });

  it("no toca el lavado de vehículos: rutas, tablas y permiso aparte", () => {
    expect(rutas).not.toContain("lavado_");
    expect(rutas).not.toContain('"LAVADO"');
    const m = leer("../../../db/migrations/0196_modulo_lavanderia.sql");
    expect(m).toContain("CREATE TABLE lavanderia_servicios");
    expect(m).toContain("CREATE TABLE lavanderia_ordenes");
    expect(m).not.toMatch(/ALTER TABLE lavado/);
    for (const mod of ["MESAS", "LAVADO", "SALON", "GOMERA", "BOUTIQUE", "COBROS", "CELULARES", "FERRETERIA", "LAVANDERIA"]) expect(m).toContain(`'${mod}'`);
  });

  it("el avance es recibido → en proceso → lista, y solo se cobra y entrega lo que está listo", () => {
    expect(rutas).toContain('EN_PROCESO: ["RECIBIDO"], LISTO: ["RECIBIDO", "EN_PROCESO"]');
    expect(rutas).toContain("Solo se cobra y entrega una orden que ya está lista");
    expect(rutas).toContain("SET estado = 'ENTREGADO'");
  });

  it("lo que se cobra por prenda debe ser un número entero; por libra o kilo admite decimales", () => {
    expect(rutas).toContain('d.unidad === "PRENDA" && !Number.isInteger(s.cantidad)');
  });

  it("la pantalla solo aparece con el módulo y el recibo se imprime con código de barras", () => {
    const app = leer("../../admin/src/App.tsx");
    expect(app).toContain('s.id !== "lavanderia" || !!modulos?.includes("LAVANDERIA")');
    const p = leer("../../admin/src/paginas/Lavanderia.tsx");
    expect(p).toContain("RECIBO DE ROPA");
    expect(p).toContain("svgCode128(codigo");
    expect(p).toContain("Avisar por WhatsApp");
    expect(p).toContain("Cobrar y entregar");
  });

  it("abonos: la orden con abonos se cobra por caja (pago previo) y no se cancela ni se factura directo", () => {
    const m = leer("../../../db/migrations/0196_modulo_lavanderia.sql");
    expect(m).toContain("CREATE TABLE lavanderia_abonos");
    expect(m).toContain("fn_inmutable");
    const r = leer("./rutas/central-lavanderia.ts");
    expect(r).toContain("/central/lavanderia/ordenes/:id/abonos");
    expect(r).toContain("Esta orden tiene abonos: no se cancela");
    expect(r).toContain("se cobra desde «Enviar a caja»");
    const pc = leer("./rutas/por-cobrar.ts");
    expect(pc).toContain("!f.apartadoId && !f.lavanderiaId && !b.pagos.length");
    expect(pc).toContain("SET por_cobrar_id = NULL"); // anular libera la orden
    // lo existente de apartados no cambia
    expect(pc).toContain("if (f.apartadoId) await c.query(\"UPDATE apartados SET estado = 'COMPLETADO'");
  });

  it("etiquetas por prenda y aviso de ropa sin recoger", () => {
    const p = leer("../../admin/src/paginas/Lavanderia.tsx");
    expect(p).toContain("imprimirEtiquetas");
    expect(p).toContain("Sin recoger hace");
  });

  it("precio de lista en servicios, total estimado y abono al recibir", () => {
    const r = leer("./rutas/central-lavanderia.ts");
    expect(r).toContain("totalEstimado");
    const p = leer("../../admin/src/paginas/Lavanderia.tsx");
    expect(p).toContain("Abono hoy (opcional)");
    expect(p).toContain("Total estimado");
  });

  it("resumen del día", () => {
    expect(leer("./rutas/central-lavanderia.ts")).toContain("/central/lavanderia/resumen");
    expect(leer("../../admin/src/paginas/Lavanderia.tsx")).toContain("Listas sin recoger (3+ días)");
  });
});
