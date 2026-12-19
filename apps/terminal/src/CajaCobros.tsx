import { useState } from "react";
import type { Ajustes } from "./api";
import type { ConfigCaja, Turno, Usuario } from "./App";
import { PanelPorCobrar } from "./PorCobrar";
import { Ticket, type VentaRegistrada } from "./Ticket";
import { TurnoCaja } from "./Turno";

/**
 * Caja v2 (módulo COBROS): aplicación aparte que SOLO cobra las ventas que otros enviaron a esta caja
 * (vendedores, recepción, taller, delivery). No escanea ni arma ventas: se elige una de la cola, se cobra,
 * se imprime el ticket y se pasa a la siguiente. Usa el mismo servidor, el mismo PIN y el mismo turno que la caja de siempre.
 */
export function CajaCobros({ ajustes, config, usuario, turno, onSalir }: {
  ajustes: Ajustes; config: ConfigCaja; usuario: Usuario; turno: Turno; onSalir: () => void;
}) {
  const [vista, setVista] = useState<"cola" | "turno">("cola");
  const [ticket, setTicket] = useState<VentaRegistrada | null>(null);
  const [cobrados, setCobrados] = useState(0);
  return (
    <div className="cobros-v2" style={{ display: "flex", flexDirection: "column", height: "100vh" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 18, padding: "10px 18px", background: "var(--primario, #0f766e)", color: "#fff", flex: "none" }}>
        <b style={{ fontSize: "1.25em" }}>FactPOS Cobros</b>
        <span>{config.sucursal} · Caja {config.numero}</span>
        <span>Cajero/a: {usuario.nombre}</span>
        <span style={{ flex: 1 }} />
        <span>{cobrados} {cobrados === 1 ? "cobro" : "cobros"} en esta sesión</span>
        <button className="boton" onClick={onSalir}>Salir</button>
      </header>
      {vista === "cola" && (
        <PanelPorCobrar key={cobrados} ajustes={ajustes} permitirSin={!!config.funciones?.sinComprobante} conOrigen textoCerrar="Turno y cierre"
          onCerrar={() => setVista("turno")}
          onCobrada={(r) => { setTicket(r); setCobrados((n) => n + 1); }} />
      )}
      {vista === "turno" && (
        <TurnoCaja ajustes={ajustes} config={config} usuario={usuario} turno={turno} pausadas={0}
          onCerrado={() => { (window as unknown as { factpos?: { turno?: (v: boolean) => void } }).factpos?.turno?.(false); onSalir(); }}
          onCerrar={() => setVista("cola")} />
      )}
      {ticket && <Ticket venta={ticket} auto config={config} usuario={usuario} onCerrar={() => setTicket(null)} />}
    </div>
  );
}
