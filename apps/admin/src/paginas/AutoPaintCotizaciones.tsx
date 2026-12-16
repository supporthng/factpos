import { useState } from "react";
import { api, hoy, rd } from "../api";
import { Aviso, Encabezado, Tabla, useDatos } from "../ui";
import { descripcionVehiculo, fechaDO } from "./AutoPaintVehiculos";
import { AnticiposOrden } from "./AutoPaintEntrega";

/**
 * AutoPaint · Cotización por piezas y servicios. Se elige el vehículo, se agregan las piezas y servicios con su importe y el sistema calcula el ITBIS
 * y el total. Al aprobarla se crea la orden de trabajo sin volver a digitar.
 */
interface Fila { id: string; numero: string; estado: string; fecha: string; total: string; placa: string; marca: string; modelo: string; anio: number | null }
interface Item { id?: string; servicio: string; pieza: string | null; tipo: string; importe: string }
interface Detalle { id: string; numero: string; estado: string; fecha: string; validaHasta: string | null; itbisPct: string; anticipoPct: string; subtotal: string; itbis: string; total: string; anticipo: string; placa: string; marca: string; modelo: string; anio: number | null; color: string | null; propietario: string | null; ordenId: string | null; items: Item[] }
interface Veh { id: string; placa: string; marca: string; modelo: string; anio: number | null; propietario: string | null }

const ESTADO: Record<string, string> = { BORRADOR: "Pendiente de aprobación", APROBADA: "Aprobada", RECHAZADA: "Rechazada" };
const TIPO: Record<string, string> = { PINTURA: "Pintura", DESABOLLADURA: "Desabolladura", MANO_OBRA: "Mano de obra", REPUESTO: "Repuesto", PULIDO: "Pulido" };
const codigo = (n: string) => `COT-${n.padStart(4, "0")}`;
const decimal = (v: string) => v.replace(/[^\d.]/g, "");

export function AutoPaintCotizaciones() {
  const [nueva, setNueva] = useState(false);
  const [ver, setVer] = useState<string | null>(null);
  const { datos, error, recargar } = useDatos<Fila[]>("/central/autopaint/cotizaciones");
  return (
    <>
      <Encabezado titulo="Cotizaciones" descripcion="Piezas y servicios por vehículo, con ITBIS y anticipo. Al aprobar se crea la orden de trabajo.">
        <button className="boton primario" onClick={() => setNueva(true)}>Nueva cotización</button>
      </Encabezado>
      {error && <Aviso texto={error} />}
      <Tabla tarjetas filas={datos ?? []} clave={(c) => c.id} vacio="Todavía no hay cotizaciones"
        columnas={[
          { titulo: "Cotización", valor: (c) => <button className="enlace" onClick={() => setVer(c.id)}><b>{codigo(c.numero)}</b></button> },
          { titulo: "Vehículo", valor: (c) => `${c.placa} · ${descripcionVehiculo(c)}` },
          { titulo: "Fecha", valor: (c) => fechaDO(c.fecha) },
          { titulo: "Total", valor: (c) => rd(c.total), der: true },
          { titulo: "Estado", valor: (c) => ESTADO[c.estado] ?? c.estado },
        ]} />
      {nueva && <FormCotizacion onCerrar={() => setNueva(false)} onGuardada={(id) => { setNueva(false); recargar(); setVer(id); }} />}
      {ver && <VerCotizacion id={ver} onCerrar={() => { setVer(null); recargar(); }} />}
    </>
  );
}

function VerCotizacion({ id, onCerrar }: { id: string; onCerrar: () => void }) {
  const { datos: c, error, recargar } = useDatos<Detalle>(`/central/autopaint/cotizaciones/${id}`);
  const [msg, setMsg] = useState<{ t: string; tipo: "ok" | "error" } | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const accion = async (que: "aprobar" | "rechazar") => {
    if (que === "rechazar" && !window.confirm("¿Marcar la cotización como rechazada por el cliente?")) return;
    setTrabajando(true); setMsg(null);
    try {
      const r = await api<{ numero?: string }>(`/central/autopaint/cotizaciones/${id}/${que}`, { metodo: "POST", cuerpo: {} });
      setMsg({ t: que === "aprobar" ? `Aprobada. Se creó la orden OT-${(r.numero ?? "").padStart(4, "0")} en el tablero.` : "Cotización rechazada.", tipo: "ok" });
      recargar();
    } catch (e) { setMsg({ t: (e as Error).message, tipo: "error" }); } finally { setTrabajando(false); }
  };
  return (
    <div className="fondo-modal" onMouseDown={onCerrar}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: 640 }}>
        {error && <Aviso texto={error} />}
        {c && (
          <>
            <h2 style={{ marginTop: 0 }}>{codigo(c.numero)} · {c.placa}</h2>
            <p className="suave" style={{ marginTop: -8 }}>{descripcionVehiculo(c)}{c.propietario ? ` · ${c.propietario}` : ""} · {ESTADO[c.estado] ?? c.estado}{c.validaHasta ? ` · válida hasta ${fechaDO(c.validaHasta + "T12:00:00")}` : ""}</p>
            <Tabla filas={c.items} clave={(i, n) => `${i.id ?? n}`} columnas={[
              { titulo: "Servicio", valor: (i) => i.servicio }, { titulo: "Pieza", valor: (i) => i.pieza ?? "—" },
              { titulo: "Tipo", valor: (i) => TIPO[i.tipo] ?? i.tipo }, { titulo: "Importe", valor: (i) => rd(i.importe), der: true },
            ]} />
            <div style={{ textAlign: "right", marginTop: 8 }}>
              <div>Subtotal <b>{rd(c.subtotal)}</b></div>
              <div>ITBIS ({Number(c.itbisPct)} %) <b>{rd(c.itbis)}</b></div>
              <div style={{ fontSize: 20 }}>Total <b>{rd(c.total)}</b></div>
              <div className="suave">Anticipo sugerido ({Number(c.anticipoPct)} %): {rd(c.anticipo)}</div>
            </div>
            {c.ordenId && <AnticiposOrden ordenId={c.ordenId} editable />}
            {msg && <Aviso texto={msg.t} tipo={msg.tipo} />}
            <div className="acciones-modal">
              <button className="boton" onClick={onCerrar}>Cerrar</button>
              {c.estado === "BORRADOR" && <button className="boton" disabled={trabajando} onClick={() => accion("rechazar")}>Rechazada</button>}
              {c.estado === "BORRADOR" && <button className="boton primario" disabled={trabajando} onClick={() => accion("aprobar")}>Aprobar y crear la orden</button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const RAPIDOS: [string, string][] = [["Pintura", "PINTURA"], ["Desabolladura", "DESABOLLADURA"], ["Mano de obra", "MANO_OBRA"], ["Repuesto", "REPUESTO"], ["Pulido", "PULIDO"]];

function FormCotizacion({ onCerrar, onGuardada }: { onCerrar: () => void; onGuardada: (id: string) => void }) {
  const { datos: vehs } = useDatos<Veh[]>("/central/autopaint/vehiculos");
  const [vehiculoId, setVehiculoId] = useState("");
  const [items, setItems] = useState<{ servicio: string; pieza: string; tipo: string; importe: string }[]>([]);
  const [itbisPct, setItbisPct] = useState("18");
  const [anticipoPct, setAnticipoPct] = useState("40");
  const [valida, setValida] = useState("");
  const [msg, setMsg] = useState("");
  const [guardando, setGuardando] = useState(false);
  const subtotal = items.reduce((s, i) => s + (Number(i.importe) || 0), 0);
  const itbis = Math.round(subtotal * (Number(itbisPct) || 0)) / 100;
  const cambiar = (n: number, p: Partial<(typeof items)[number]>) => setItems((x) => x.map((i, j) => (j === n ? { ...i, ...p } : i)));
  const guardar = async () => {
    if (!vehiculoId) { setMsg("Elija el vehículo"); return; }
    const validos = items.filter((i) => i.servicio.trim() && Number(i.importe) >= 0 && i.importe !== "");
    if (!validos.length) { setMsg("Agregue al menos una pieza o servicio con su importe"); return; }
    setGuardando(true); setMsg("");
    try {
      const r = await api<{ id: string }>("/central/autopaint/cotizaciones", {
        metodo: "POST",
        cuerpo: { vehiculoId, validaHasta: valida || null, itbisPct: Number(itbisPct) || 0, anticipoPct: Number(anticipoPct) || 0,
          items: validos.map((i) => ({ servicio: i.servicio.trim(), pieza: i.pieza.trim() || null, tipo: i.tipo, importe: Number(i.importe) })) },
      });
      onGuardada(r.id);
    } catch (e) { setMsg((e as Error).message); } finally { setGuardando(false); }
  };
  return (
    <div className="fondo-modal" onMouseDown={onCerrar}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: 720, width: "100%", maxHeight: "92vh", overflow: "auto" }}>
        <h2 style={{ marginTop: 0 }}>Nueva cotización</h2>
        <div className="dos-col">
          <label className="campo"><span>Vehículo</span>
            <select value={vehiculoId} onChange={(e) => setVehiculoId(e.target.value)}>
              <option value="">Elegir…</option>
              {(vehs ?? []).map((v) => <option key={v.id} value={v.id}>{v.placa} · {descripcionVehiculo(v)}{v.propietario ? ` · ${v.propietario}` : ""}</option>)}
            </select></label>
          <label className="campo"><span>Válida hasta</span><input type="date" min={hoy()} value={valida} onChange={(e) => setValida(e.target.value)} /></label>
        </div>
        {items.map((i, n) => (
          <div key={n} className="dos-col" style={{ alignItems: "end" }}>
            <label className="campo"><span>{TIPO[i.tipo]} · servicio</span><input value={i.servicio} placeholder="Ej.: Pintura de bonete" onChange={(e) => cambiar(n, { servicio: e.target.value })} /></label>
            <div style={{ display: "flex", gap: 6 }}>
              <label className="campo" style={{ flex: 1 }}><span>Pieza</span><input value={i.pieza} onChange={(e) => cambiar(n, { pieza: e.target.value })} /></label>
              <label className="campo" style={{ width: 110 }}><span>Importe</span><input className="numero" inputMode="decimal" value={i.importe} onChange={(e) => cambiar(n, { importe: decimal(e.target.value) })} /></label>
              <button className="enlace" onClick={() => setItems((x) => x.filter((_, j) => j !== n))} aria-label="Quitar">✕</button>
            </div>
          </div>
        ))}
        <div className="chips" style={{ margin: "8px 0" }}>
          <span className="suave pequeno">+ Agregar:</span>
          {RAPIDOS.map(([t, k]) => <button key={k} type="button" className="chip" onClick={() => setItems((x) => [...x, { servicio: "", pieza: "", tipo: k, importe: "" }])}>{t}</button>)}
        </div>
        <div className="dos-col">
          <label className="campo"><span>ITBIS (%)</span><input inputMode="decimal" value={itbisPct} onChange={(e) => setItbisPct(decimal(e.target.value))} /></label>
          <label className="campo"><span>Anticipo sugerido (%)</span><input inputMode="decimal" value={anticipoPct} onChange={(e) => setAnticipoPct(decimal(e.target.value))} /></label>
        </div>
        <div style={{ textAlign: "right" }}>
          <div>Subtotal <b>{rd(subtotal)}</b></div>
          <div>ITBIS <b>{rd(itbis)}</b></div>
          <div style={{ fontSize: 20 }}>Total <b>{rd(subtotal + itbis)}</b></div>
        </div>
        {msg && <Aviso texto={msg} />}
        <div className="acciones-modal">
          <button className="boton" onClick={onCerrar}>Cancelar</button>
          <button className="boton primario" disabled={guardando} onClick={guardar}>{guardando ? "Guardando…" : "Guardar cotización"}</button>
        </div>
      </div>
    </div>
  );
}
