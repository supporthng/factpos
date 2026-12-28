import { describe, expect, it } from "vitest";
import { seccionDisponible, funcionProductoDisponible, SECCIONES_POR_TIPO, SECCIONES_POR_MODULO } from "./modulos-por-tipo.js";
import { MODULOS_EMPRESA } from "./modulos-empresa.js";
import { TIPOS_NEGOCIO } from "./tipo-negocio.js";

describe("pantallas por tipo de negocio", () => {
  it("cada pantalla exclusiva apunta a tipos que existen", () => {
    for (const tipos of Object.values(SECCIONES_POR_TIPO)) for (const t of tipos) expect(TIPOS_NEGOCIO).toContain(t);
  });
  it("la farmacia solo la ve la farmacia; la mueblería su cobranza y entregas", () => {
    expect(seccionDisponible("farmacia", "FARMACIA")).toBe(true);
    for (const t of ["TIENDA", "MUEBLERIA", "BAR"]) expect(seccionDisponible("farmacia", t)).toBe(false);
    for (const id of ["planes", "cobranza", "mora", "entregas"]) {
      expect(seccionDisponible(id, "MUEBLERIA")).toBe(true);
      for (const t of ["TIENDA", "FARMACIA", "RESTAURANTE"]) expect(seccionDisponible(id, t)).toBe(false);
    }
  });
  it("lo común (ventas, inventario, cuentas por cobrar…) lo ve todo tipo; sin tipo conocido no se esconde nada", () => {
    for (const t of TIPOS_NEGOCIO) for (const id of ["vender", "facturas", "productos", "cxc", "atrasados", "recibos", "comisiones"]) expect(seccionDisponible(id, t)).toBe(true);
    expect(seccionDisponible("farmacia", "")).toBe(true);
    expect(seccionDisponible("planes", null)).toBe(true);
  });
  it("series y servicio técnico: tiendas y mueblerías, no bares ni farmacias", () => {
    for (const id of ["series", "servicio"]) {
      expect(seccionDisponible(id, "TIENDA")).toBe(true);
      expect(seccionDisponible(id, "MUEBLERIA")).toBe(true);
      expect(seccionDisponible(id, "FARMACIA")).toBe(false);
      expect(seccionDisponible(id, "BAR")).toBe(false);
    }
  });
  it("el módulo CELULARES enciende planes, cobranza y mora en una tienda, y nada más", () => {
    for (const id of ["planes", "cobranza", "mora"]) {
      expect(seccionDisponible(id, "TIENDA")).toBe(false); // la tienda sin el módulo queda como siempre
      expect(seccionDisponible(id, "TIENDA", [])).toBe(false);
      expect(seccionDisponible(id, "TIENDA", ["GOMERA"])).toBe(false);
      expect(seccionDisponible(id, "TIENDA", ["CELULARES"])).toBe(true);
    }
    for (const id of ["entregas", "apartados", "farmacia"]) expect(seccionDisponible(id, "TIENDA", ["CELULARES"])).toBe(false);
    expect(seccionDisponible("mora", "MUEBLERIA")).toBe(true);
  });
  it("cada módulo que enciende pantallas es un módulo que existe", () => {
    for (const m of Object.keys(SECCIONES_POR_MODULO)) expect(MODULOS_EMPRESA as readonly string[]).toContain(m);
  });
  it("las pantallas de AutoPaint solo las ve AUTOPAINT; los demás tipos no ven nada nuevo", () => {
    for (const id of Object.keys(SECCIONES_POR_TIPO).filter((k) => k.startsWith("ap-"))) {
      expect(seccionDisponible(id, "AUTOPAINT")).toBe(true);
      for (const t of TIPOS_NEGOCIO.filter((x) => x !== "AUTOPAINT")) expect(seccionDisponible(id, t)).toBe(false);
    }
    for (const id of ["farmacia", "planes", "series", "servicio"]) if (id !== "series" && id !== "servicio") expect(seccionDisponible(id, "AUTOPAINT")).toBe(false);
  });
  it("funciones de la ficha del producto", () => {
    expect(funcionProductoDisponible("valeConsumos", "DISCOTECA")).toBe(true);
    expect(funcionProductoDisponible("valeConsumos", "TIENDA")).toBe(false);
    expect(funcionProductoDisponible("seriesGarantia", "FARMACIA")).toBe(false);
    expect(funcionProductoDisponible("tragos", "MUEBLERIA")).toBe(false);
    expect(funcionProductoDisponible("tragos", "")).toBe(true);
  });

  it("el módulo BOUTIQUE enciende los apartados en una tienda, y nada más", () => {
    expect(seccionDisponible("apartados", "TIENDA", ["BOUTIQUE"])).toBe(true);
    expect(seccionDisponible("apartados", "TIENDA", [])).toBe(false);
    expect(seccionDisponible("apartados", "TIENDA", ["CELULARES"])).toBe(false);
    for (const id of ["planes", "cobranza", "mora", "entregas", "farmacia"]) expect(seccionDisponible(id, "TIENDA", ["BOUTIQUE"])).toBe(false);
    // la mueblería sigue igual y las pantallas de todos no cambian
    expect(seccionDisponible("apartados", "MUEBLERIA")).toBe(true);
    expect(seccionDisponible("ventas", "TIENDA", ["BOUTIQUE"])).toBe(true);
  });

  it("el módulo FERRETERIA enciende las entregas en una tienda, y nada más", () => {
    expect(seccionDisponible("entregas", "TIENDA", ["FERRETERIA"])).toBe(true);
    expect(seccionDisponible("entregas", "TIENDA", [])).toBe(false);
    for (const id of ["planes", "cobranza", "mora", "apartados", "farmacia"]) expect(seccionDisponible(id, "TIENDA", ["FERRETERIA"])).toBe(false);
    expect(seccionDisponible("entregas", "MUEBLERIA")).toBe(true);
  });
});

describe("secciones ocultas por tipo", () => {
  it("la discoteca no usa delivery y los demás tipos siguen igual", () => {
    expect(seccionDisponible("delivery", "DISCOTECA")).toBe(false);
    for (const t of ["TIENDA", "BAR", "RESTAURANTE", "COMIDA_RAPIDA", "FARMACIA", "MUEBLERIA"]) expect(seccionDisponible("delivery", t)).toBe(true);
    expect(seccionDisponible("delivery", null)).toBe(true);
  });
});
