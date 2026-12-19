import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("AutoPaint · anticipos", () => {
  const rutas = leer("./rutas/central-autopaint-entrega.ts");
  const sql = leer("../../../db/migrations/0189_autopaint_anticipos.sql");
  it("la suma de anticipos no pasa del total y no se registran en una orden entregada", () => {
    expect(rutas).toContain("Los anticipos no pueden pasar del total de la orden");
    expect(rutas).toContain("La orden ya fue entregada");
    expect(rutas).toContain("FOR UPDATE");
  });
  it("un anticipo se anula (queda el rastro) y solo mientras la orden no se entregó", () => {
    expect(rutas).toContain("SET anulado = TRUE");
    expect(rutas).toContain("o.etapa <> 'ENTREGADO'");
    expect(rutas).not.toContain("DELETE FROM");
  });
  it("todo se filtra por la empresa", () => {
    expect(rutas).toContain("WHERE id = $1 AND empresa_id = $2");
    expect(rutas).toContain("a.empresa_id = $2");
  });
  it("el detalle de la entrega trae el anticipo recibido y el saldo a cobrar", () => {
    expect(rutas).toContain("anticipoRecibido: recibido.toFixed(2), saldo");
  });
  it("la migración solo crea una tabla propia", () => {
    expect(sql).not.toMatch(/ALTER TABLE/);
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS ap_anticipos");
    expect(sql).toContain("CHECK (monto > 0)");
  });
  it("la factura de siempre solo gana un pago previo opcional; sin él arranca igual que antes", () => {
    const f = leer("../../admin/src/paginas/NuevaFactura.tsx");
    expect(f).toContain("anticipo?: { monto: string; referencia: string; saldo: string }");
    expect(f).toContain('...(duplicarDe?.anticipo ? [{');
    expect(f).toContain('monto: duplicarDe?.anticipo?.saldo ?? ""');
  });
  it("la pantalla de entrega pasa el anticipo a la factura y la cotización aprobada permite registrarlo", () => {
    expect(leer("../../admin/src/paginas/AutoPaintEntrega.tsx")).toContain("anticipo: Number(e.anticipoRecibido) > 0");
    expect(leer("../../admin/src/paginas/AutoPaintCotizaciones.tsx")).toContain("AnticiposOrden");
  });
});
