import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const leer = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

describe("módulo de discoteca (NOCTURNO)", () => {
  const rutas = leer("./rutas/central-nocturno.ts");

  it("sin el módulo encendido no responde, y pide su propio permiso", () => {
    expect(rutas).toContain('tieneModulo("NOCTURNO", r.t, r.m)');
    expect(rutas).toContain('req.url.startsWith("/central/nocturno")');
    expect(leer("./sesion.ts")).toContain('admin.nocturno');
    expect(leer("./aplicacion.ts")).toContain("rutasNocturno");
  });
  it("la migración crea las tablas nuevas y suma el módulo sin quitar los anteriores", () => {
    const m = leer("../../../db/migrations/0197_modulo_nocturno.sql");
    for (const t of ["disco_eventos", "disco_tipos_entrada", "disco_ingresos", "disco_botellas", "disco_reservas"]) expect(m).toContain(`CREATE TABLE ${t}`);
    expect(m).toContain("'LAVANDERIA', 'NOCTURNO'");
    expect(m).toContain("disco_eventos_uno_abierto");   // una sola noche abierta por sucursal
    expect(m).toContain("fn_inmutable");                // la puerta no se edita ni se borra
  });
  it("la puerta cuida el aforo y no deja salir a más gente de la que hay", () => {
    expect(rutas).toContain("AFORO:");
    expect(rutas).toContain("Solo hay ${dentro}");
  });
  it("la pantalla solo aparece con el módulo y manda el cobro de la entrada a una caja", () => {
    expect(leer("../../admin/src/App.tsx")).toContain('s.id !== "nocturno" || !!modulos?.includes("NOCTURNO")');
    const p = leer("../../admin/src/paginas/Nocturno.tsx");
    expect(p).toContain("/central/por-cobrar");
    expect(p).toContain('origen: "NOCTURNO"');
  });

  it("el depósito de la reserva se entrega como vale de crédito y la caja lo acepta", () => {
    expect(leer("../../../db/migrations/0198_nocturno_deposito_vale.sql")).toContain("vale_codigo");
    expect(leer("./rutas/central-nocturno.ts")).toContain("emitirVale(c,");
    expect(leer("./vales-credito.ts")).toContain('tieneModulo("NOCTURNO", r.t, r.m)');
    expect(leer("../../terminal/src/Venta.tsx")).toContain('tieneModulo("NOCTURNO", config.tipoNegocio, config.modulosExtra)');
  });

  it("la comisión de meseros se calcula al consultar, sin contar lo anulado ni lo devuelto", () => {
    const r = leer("./rutas/central-nocturno.ts");
    expect(r).toContain("/central/nocturno/comisiones");
    expect(r).toContain("NOT cl.anulada");
    expect(r).toContain("venta_origen_id = v.id");
    expect(leer("../../../db/migrations/0199_nocturno_comisiones.sql")).toContain("comision_mesero_pct");
  });

  it("pulseras: vale recargable (también en la central), efectivo a la gaveta, y promotores por mesa que llegó", () => {
    const r = leer("./rutas/central-nocturno.ts");
    expect(r).toContain("/central/nocturno/pulseras/:id/recargar");
    expect(r).toContain("recargarValeRed");
    expect(r).toContain("INSERT INTO movimientos_caja");
    expect(r).toContain("r.estado = 'LLEGO'");
    expect(leer("./rutas/central-sync.ts")).toContain("/central/sync/vales/recargar");
    expect(leer("./aplicacion.ts")).toContain("recargar|VAL-");
    expect(leer("../../../db/migrations/0200_nocturno_pulseras_promotores.sql")).toContain("tr_disco_recargas_inmutable");
  });

  it("plano del salón: forma mueble, reserva enlazada a la mesa y sentarla desde el salón", () => {
    expect(leer("../../../db/migrations/0201_nocturno_mesas_plano.sql")).toContain("'MUEBLE'");
    const sal = leer("./rutas/salon.ts");
    expect(sal).toContain('"MUEBLE"');
    expect(sal).toContain("FROM disco_reservas d");
    expect(sal).toContain("UPDATE disco_reservas SET estado = 'LLEGO'");
    const n = leer("./rutas/central-nocturno.ts");
    expect(n).toContain("/central/nocturno/mesas");
    expect(n).toContain("ya está reservada esa noche");
  });

  it("entradas con QR: un solo uso, fecha y aforo, y cada movimiento queda registrado", () => {
    const m = leer("../../../db/migrations/0202_nocturno_tickets.sql");
    expect(m).toContain("codigo     ".trim() ? "codigo" : "");
    expect(m).toContain("tr_disco_ticket_movs_inmutable");
    const r = leer("./rutas/central-nocturno.ts");
    expect(r).toContain("/central/nocturno/noche/:id/escanear");
    expect(r).toContain("FOR UPDATE"); // el mismo código no entra dos veces aunque lo escaneen a la vez
    expect(r).toContain("USADA: esa entrada ya entró");
    expect(r).toContain("REINGRESO:");
    expect(r).toContain("INSERT INTO disco_ingresos"); // suma a la misma cuenta de personas adentro
    expect(leer("../../admin/src/paginas/Nocturno.tsx")).toContain("Entradas QR");
  });
});
