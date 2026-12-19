import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("IMEI en la caja de una tienda de celulares", () => {
  const venta = leer("../../terminal/src/Venta.tsx");
  const cobro = leer("../../terminal/src/Cobro.tsx");
  const series = leer("../../terminal/src/SeriesEquipo.tsx");
  const rutas = leer("./rutas/ventas.ts");
  const catalogo = leer("./rutas/productos.ts");

  it("solo pide el IMEI con el módulo CELULARES y un producto que lleva serie", () => {
    expect(venta).toContain('config.modulosExtra?.includes("CELULARES") && !!prod.usaSeries');
    expect(venta).toContain('if (pideSeries(prod) && !series) {');
  });
  it("la línea con series no se junta con otra y su cantidad es la de las series", () => {
    expect(venta).toContain("prod.esPesable || prod.precioVariable || series ? -1");
    expect(venta).toContain("linea.series?.length");
  });
  it("las series viajan con cada línea al cobrar y la caja las acepta", () => {
    expect(venta).toContain("...(l.series?.length ? { series: l.series } : {})");
    expect(cobro).toContain("series?: string[]");
    expect(rutas).toContain("series: z.array(z.string().trim().min(1).max(40)).max(500).optional()");
  });
  it("sin conexión no se venden equipos con IMEI (la serie y su garantía deben quedar registradas)", () => {
    expect(cobro).toContain("Los equipos con IMEI no se pueden vender sin conexión");
  });
  it("el catálogo avisa qué productos llevan serie", () => {
    expect(catalogo).toContain("'usaSeries', p.usa_series");
  });
  it("la pantalla del IMEI revisa faltantes, repetidos y los que ya están en la venta", () => {
    expect(series).toContain("series.length === cantidad");
    expect(series).toContain("está repetido");
    expect(series).toContain("ya está en esta venta");
  });
  it("las pantallas que abren la búsqueda cierran el modal antes de agregar (para que el IMEI pueda abrirse)", () => {
    expect(venta).toContain('onElegir={(p) => { setModal(null); agregar(p, "1"); }}');
    expect(venta).toContain('onAgregar={(p) => { setModal(null); agregar(p, "1"); }}');
  });
});
