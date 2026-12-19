import { describe, expect, it } from "vitest";
import { cotizarCarrito, type LineaCarrito } from "./carrito.js";

const linea = (extra: Partial<LineaCarrito> = {}): LineaCarrito => ({
  cantidad: "2", precio: "100.00", tasaItbis: "0.18", precioIncluyeItbis: true, esPesable: false, nombre: "Producto", ofertas: [], ...extra,
});

describe("descuento por nivel de precio (precios 2 y 3 como % sobre el precio 1)", () => {
  it("cobra el precio 1 y marca el descuento en la línea", () => {
    const r = cotizarCarrito([linea({ descuentoNivelPct: "10" })]);
    expect(r.lineas[0]!.descuentoNivel).toBe("20.00");   // 10 % de 200
    expect(r.lineas[0]!.calc.descuento).toBe("20.00");
    expect(r.totales.total).toBe("180.00");
  });

  it("el precio con descuento queda en múltiplo de 5", () => {
    // 13 % menos que 2,420 = 2,105.40 → 2,105
    const r = cotizarCarrito([linea({ cantidad: "1", precio: "2420.00", descuentoNivelPct: "13" })]);
    expect(r.totales.total).toBe("2105.00");
    // por unidad: 105 − 13 % = 91.35 → 90, por 3 unidades = 270
    const r3 = cotizarCarrito([linea({ cantidad: "3", precio: "105.00", descuentoNivelPct: "13" })]);
    expect(r3.totales.total).toBe("270.00");
  });

  it("sin porcentaje no cambia nada", () => {
    const r = cotizarCarrito([linea()]);
    expect(r.lineas[0]!.descuentoNivel).toBe("0.00");
    expect(r.totales.total).toBe("200.00");
  });

  it("un descuento manual reemplaza al del nivel (no se acumulan)", () => {
    const r = cotizarCarrito([linea({ descuentoNivelPct: "10", descuentoManual: "5.00" })]);
    expect(r.lineas[0]!.descuentoNivel).toBe("0.00");
    expect(r.totales.total).toBe("195.00");
  });

  it("base e ITBIS cuadran con el total", () => {
    const r = cotizarCarrito([linea({ cantidad: "3", precio: "59.90", descuentoNivelPct: "12.5" })]);
    const c = r.lineas[0]!.calc;
    expect(Number(c.base) + Number(c.itbis)).toBeCloseTo(Number(c.total), 2);
  });
});

describe("«el segundo a X %» (oferta entre líneas, por modelo o categoría)", () => {
  const seg = (o: Partial<import("./promociones.js").Oferta> = {}): import("./promociones.js").Oferta => ({
    id: "seg", nombre: "SEGUNDO A 50", tipo: "SEGUNDO_A", valor: "50", lleva: null, paga: null, cantidadMinima: "1",
    iniciaEn: "2020-01-01T00:00:00Z", terminaEn: "2099-01-01T00:00:00Z", diasSemana: null, horaDesde: null, horaHasta: null, prioridad: 0, ...o,
  });
  const conSeg = (cantidad: string, precio: string, extra: Partial<LineaCarrito> = {}) =>
    linea({ cantidad, precio, tasaItbis: "0", precioIncluyeItbis: false, ofertas: [seg()], ...extra });

  it("dos tallas distintas del mismo modelo: la más barata lleva el 50 %", () => {
    const r = cotizarCarrito([conSeg("1", "1450.00"), conSeg("1", "1200.00")]);
    expect(r.lineas[0]!.oferta).toBeNull();
    expect(r.lineas[1]!.oferta!.descuento).toBe("600.00");
    expect(r.lineas[1]!.oferta!.nombre).toBe("SEGUNDO A 50");
  });

  it("la más cara va a precio normal sin importar el orden del carrito", () => {
    const r = cotizarCarrito([conSeg("1", "1200.00"), conSeg("1", "1450.00")]);
    expect(r.lineas[0]!.oferta!.descuento).toBe("600.00");
    expect(r.lineas[1]!.oferta).toBeNull();
  });

  it("tres piezas: una pareja y la tercera a precio normal; cuatro piezas: dos parejas", () => {
    const tres = cotizarCarrito([conSeg("3", "100.00")]);
    expect(tres.lineas[0]!.oferta!.descuento).toBe("50.00"); // 1 pieza a mitad
    const cuatro = cotizarCarrito([conSeg("4", "100.00")]);
    expect(cuatro.lineas[0]!.oferta!.descuento).toBe("100.00");
    expect(cuatro.totales.total).toBe("300.00");
  });

  it("una sola pieza no lleva descuento", () => {
    const r = cotizarCarrito([conSeg("1", "100.00")]);
    expect(r.lineas[0]!.oferta).toBeNull();
    expect(r.totales.total).toBe("100.00");
  });

  it("solo cuentan las líneas que cubre la oferta", () => {
    const r = cotizarCarrito([conSeg("1", "500.00"), linea({ cantidad: "1", precio: "300.00", tasaItbis: "0", precioIncluyeItbis: false, ofertas: [] })]);
    expect(r.lineas.every((l) => l.oferta === null)).toBe(true);
  });

  it("no se acumula con un descuento manual ni con otra oferta de la línea", () => {
    const manual = cotizarCarrito([conSeg("1", "500.00"), conSeg("1", "400.00", { descuentoManual: "10.00" })]);
    expect(manual.lineas[1]!.oferta).toBeNull();
    const otra = cotizarCarrito([conSeg("1", "500.00"), conSeg("1", "400.00", { ofertas: [seg(), { ...seg(), id: "pct", nombre: "10 %", tipo: "PORCENTAJE", valor: "10" }] })]);
    expect(otra.lineas[1]!.oferta!.nombre).toBe("10 %");
    expect(otra.lineas[0]!.oferta).toBeNull(); // la pareja se quedó sin segunda pieza
  });

  it("el ITBIS se calcula sobre lo realmente cobrado", () => {
    const r = cotizarCarrito([conSeg("1", "1000.00", { tasaItbis: "0.18", precioIncluyeItbis: true }), conSeg("1", "1000.00", { tasaItbis: "0.18", precioIncluyeItbis: true })]);
    expect(r.totales.total).toBe("1500.00");
    expect(r.totales.itbis).toBe("228.81"); // 1,500 / 1.18 × 0.18, no sobre 2,000
  });

  it("vigencia por fecha y hora", () => {
    const vencida = seg({ terminaEn: "2021-01-01T00:00:00Z" });
    const r = cotizarCarrito([conSeg("1", "500.00", { ofertas: [vencida] }), conSeg("1", "400.00", { ofertas: [vencida] })]);
    expect(r.totales.total).toBe("900.00");
  });

  it("con precio de nivel (descuento por nivel) la oferta lo reemplaza", () => {
    const r = cotizarCarrito([conSeg("1", "1000.00", { descuentoNivelPct: "10" }), conSeg("1", "1000.00", { descuentoNivelPct: "10" })]);
    expect(r.lineas[1]!.oferta!.descuento).toBe("500.00");
    expect(r.lineas[1]!.descuentoNivel).toBe("0.00");
  });
});
