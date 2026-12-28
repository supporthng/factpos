import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { esCodigoVale } from "./vales-credito.js";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("vales de crédito de la boutique", () => {
  it("reconoce el código del vale y no confunde otras referencias de pago", () => {
    expect(esCodigoVale("VAL-Z3QZEQJD")).toBe(true);
    expect(esCodigoVale("val-z3qzeqjd")).toBe(true);
    expect(esCodigoVale("VAL-Z3QZEQJ")).toBe(false);   // corto
    expect(esCodigoVale("VAL-Z3QZEQJ0")).toBe(false);  // 0, O, 1, I no existen en el código
    expect(esCodigoVale("TRANSF-12345")).toBe(false);
    expect(esCodigoVale(null)).toBe(false);
  });

  it("la devolución con vale no devuelve dinero: la nota de crédito queda pagada con el vale", () => {
    const f = leer("./rutas/facturas.ts");
    expect(f).toContain("for (const [n, p] of a.vale ? [] : pagos.entries())");
    expect(f).toContain("'OTRO', $2, $3");
    expect(f).toContain("empresaUsaVales"); // solo con el módulo de boutique
  });

  it("solo se aplica un pago OTRO con referencia de vale; los demás pagos quedan igual", () => {
    const v = leer("./rutas/ventas.ts");
    expect(v).toContain('p.formaPago === "OTRO" && esCodigoVale(p.referencia)');
  });

  it("el saldo se descuenta con la fila bloqueada, valida plazo y saldo, y cada uso queda registrado", () => {
    const f = leer("./vales-credito.ts");
    expect(f).toContain("FOR UPDATE");
    expect(f).toContain("venció el");
    expect(f).toContain("solo tiene RD$");
    expect(f).toContain("INSERT INTO vale_usos");
  });

  it("el plazo es de 30 días si el negocio no fija otro", () => {
    const m = leer("../../../db/migrations/0195_vales_credito.sql");
    expect(m).toContain("plazo_dias  INTEGER NOT NULL DEFAULT 30");
  });

  it("la caja consulta el vale en una ruta propia (no la de los vales de consumo) y solo con el módulo", () => {
    const r = leer("./rutas/caja-vales.ts");
    expect(r).toContain('"/cajas/:cajaId/vales-credito/:codigo"');
    expect(r).toContain("empresaUsaVales");
    expect(leer("./aplicacion.ts")).toContain("app.register(rutasCajaVales)");
  });

  it("la pantalla de cobro solo ofrece el vale con el módulo, lo manda como pago OTRO y no lo usa sin servidor", () => {
    const c = leer("../../terminal/src/Cobro.tsx");
    const v = leer("../../terminal/src/Venta.tsx");
    expect(v).toContain('usaVales={tieneModulo("BOUTIQUE", config.tipoNegocio, config.modulosExtra)}');
    expect(c).toContain('{ formaPago: "OTRO", monto: valeAplicado.toFixed(2), referencia: vale.codigo }');
    expect(c).toContain("Sin servidor no se aplican vales de crédito");
    expect(c).toContain("Decimal.min(new Decimal(vale.saldo), new Decimal(total))"); // nunca más que el saldo ni que el total
  });

  it("la administración imprime el vale con código de barras, monto y vencimiento, y no promete lo que aún no hace", () => {
    const f = leer("../../admin/src/paginas/Facturas.tsx");
    expect(f).toContain("VALE DE CRÉDITO");
    expect(f).toContain("svgCode128(v.codigo");
    expect(f).toContain("Válido hasta el");
    expect(f).toContain("Imprimir vale");
    expect(f).not.toContain("en cualquier caja"); // el vale de otra sucursal llega en una fase posterior
  });

  it("con central, el saldo lo lleva la central: la caja consulta y descuenta allá, y la venta fallida se reversa", () => {
    const v = leer("./vales-credito.ts");
    expect(v).toContain("/central/sync/vales/usar");
    expect(v).toContain("/central/sync/vales/reversar");
    expect(v).toContain("if (!syncActiva()) return aplicarVale(c, a)"); // sin central (una sola sucursal) usa la base local
    expect(v).toContain("Sin conexión con la central");
    const r = leer("./rutas/ventas.ts");
    expect(r).toContain("reversarUsoValeRed");
    expect(r).toContain("valesUsados?.push");
  });

  it("la central recibe los vales emitidos en las sucursales y sus rutas de sincronización no piden sesión de administración", () => {
    expect(leer("./sync/outbox.ts")).toContain('"vales_credito"');
    expect(leer("./rutas/central-sync.ts")).toContain('case "vales_credito"');
    expect(leer("./aplicacion.ts")).toContain("central\\/sync\\/vales\\/");
    const m = leer("../../../db/migrations/0195_vales_credito.sql");
    expect(m).not.toContain("REFERENCES ventas"); // en la central la venta puede llegar después que el vale
    expect(m).toContain("monto <> 0");              // el reverso se anota como uso negativo
  });
});
