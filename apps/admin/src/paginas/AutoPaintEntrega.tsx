import { useState } from "react";
import { api, puede, rd } from "../api";
import { Aviso, Encabezado, Tabla, useCatalogo, useDatos } from "../ui";
import { NuevaFactura, type BaseDuplicada } from "./NuevaFactura";

/**
 * AutoPaint · Entrega y facturación: el vehículo listo se revisa con el control de calidad, se deja la garantía y se cobra con una factura normal
 * (la misma pantalla de factura del sistema, con su comprobante fiscal). Al emitirla, la orden queda entregada y enlazada a la factura.
 * Los trabajos se facturan con un producto de tipo servicio de AutoPaint, con el precio de cada trabajo de la cotización aprobada.
 */
interface OrdenFila { id: string; numero: string; placa: string; marca: string; modelo: string; etapa: string }
interface Entrega {
  id: string; numero: string; etapa: string; trabajo: string | null; calidad: Record<string, boolean> | null; garantia: string | null; ventaId: string | null; lista: boolean;
  placa: string; marca: string; modelo: string; anio: number | null; propietario: string | null; cotizacion: string | null;
  subtotal: string | null; itbis: string | null; total: string | null; anticipo: string | null; itbisPct: string | null;
  items: { servicio: string; pieza: string | null; tipo: string; importe: string }[]; puntos: string[];
  anticipoRecibido: string; saldo: string | null; anticipos: Anticipo[];
}
export interface Anticipo { id: string; monto: string; formaPago: string; referencia: string | null; fecha: string }
const PUNTO: Record<string, string> = {
  pintura: "Pintura pareja, sin diferencia de tono", brillo: "Brillo y barniz sin gotas ni ojos de pescado", piezas: "Piezas montadas y bien ajustadas",
  luces: "Luces, sensores y molduras en su lugar", limpieza: "Vehículo lavado y limpio por dentro",
};
export const SKU_SERVICIO_AUTOPAINT = "AUTOPAINT-SERV";

export function AutoPaintEntrega() {
  const ordenes = useDatos<{ ordenes: OrdenFila[] }>("/central/autopaint/ordenes");
  const [id, setId] = useState<string | null>(null);
  const listas = (ordenes.datos?.ordenes ?? []).filter((o) => o.etapa === "LISTO");
  return (
    <>
      <Encabezado titulo="Entrega y facturación" descripcion="Los vehículos listos: control de calidad, garantía y cobro con factura." />
      {ordenes.error && <Aviso texto={ordenes.error} />}
      {!id && (
        <Tabla tarjetas filas={listas} clave={(o) => o.id} vacio="No hay vehículos listos para entregar. Mueva una orden a «Listos» en el tablero."
          columnas={[
            { titulo: "Orden", valor: (o) => <button className="enlace" onClick={() => setId(o.id)}><b>OT-{o.numero.padStart(4, "0")}</b></button> },
            { titulo: "Vehículo", valor: (o) => `${o.placa} · ${o.marca} ${o.modelo}` },
          ]} />
      )}
      {id && <Detalle key={id} id={id} onVolver={() => { setId(null); ordenes.recargar(); }} />}
    </>
  );
}

function Detalle({ id, onVolver }: { id: string; onVolver: () => void }) {
  const { datos: e, error, recargar } = useDatos<Entrega>(`/central/autopaint/ordenes/${id}/entrega`);
  const { productos } = useCatalogo();
  const aux = useDatos<{ impuestos: { id: string; nombre: string; tasa: number }[] }>("/central/productos-auxiliares");
  const [marcas, setMarcas] = useState<Record<string, boolean> | null>(null);
  const [garantia, setGarantia] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ t: string; tipo: "ok" | "error" } | null>(null);
  const [cobrando, setCobrando] = useState(false);
  const precioLibre = puede("venta.precio_libre");
  if (error) return <Aviso texto={error} />;
  if (!e) return null;
  const calidad = marcas ?? e.calidad ?? {};
  const garantiaTxt = garantia ?? e.garantia ?? "";
  const completa = e.puntos.every((k) => calidad[k] === true);
  const servicio = productos.find((p) => p.sku === SKU_SERVICIO_AUTOPAINT);
  const presentacion = servicio?.presentaciones[0];
  const guardar = async () => { await api(`/central/autopaint/ordenes/${id}/entrega`, { metodo: "PUT", cuerpo: { calidad: Object.fromEntries(e.puntos.map((k) => [k, calidad[k] === true])), garantia: garantiaTxt.trim() || null } }); };

  const crearServicio = async () => {
    const itbis = aux.datos?.impuestos.find((i) => i.tasa === 0.18) ?? aux.datos?.impuestos[0];
    if (!itbis) { setMsg({ t: "No hay ITBIS configurado", tipo: "error" }); return; }
    try {
      await api("/central/productos", { metodo: "POST", cuerpo: {
        sku: SKU_SERVICIO_AUTOPAINT, nombre: "Trabajo de desabolladura y pintura", tipo: "SERVICIO", impuestoId: itbis.id, precioIncluyeItbis: false, categoriaId: null,
        presentaciones: [{ nombre: "Unidad", factor: "1", codigos: [], precios: { "1": "1.00" }, porcentajes: {}, bases: {} }], sucursales: [], proveedores: [],
      } });
      window.dispatchEvent(new Event("factpos:catalogo"));
      setMsg({ t: "Servicio de facturación creado. Ya puede cobrar.", tipo: "ok" });
    } catch (er) { setMsg({ t: (er as Error).message, tipo: "error" }); }
  };
  const iniciarCobro = async () => {
    setMsg(null);
    try { await guardar(); await recargar(); setCobrando(true); } catch (er) { setMsg({ t: (er as Error).message, tipo: "error" }); }
  };

  if (cobrando && presentacion) {
    const base: BaseDuplicada = {
      tipo: "E32", cliente: null,
      notas: `AutoPaint OT-${e.numero.padStart(4, "0")} · ${e.placa} · ${e.marca} ${e.modelo}`,
      motivoPrecio: `Cotización COT-${(e.cotizacion ?? "").padStart(4, "0")} aprobada por el cliente`,
      anticipo: Number(e.anticipoRecibido) > 0 && e.saldo ? { monto: e.anticipoRecibido, referencia: `Anticipo OT-${e.numero.padStart(4, "0")}`, saldo: e.saldo } : undefined,
      lineas: e.items.map((i) => ({ presentacionId: presentacion.id, nombre: `${i.servicio}${i.pieza ? ` · ${i.pieza}` : ""}`, cantidad: "1", descuento: "", precio: Number(i.importe).toFixed(2) })),
    };
    return <NuevaFactura duplicarDe={base} onCerrar={() => setCobrando(false)}
      onCreada={async (ventaId) => {
        try { await api(`/central/autopaint/ordenes/${id}/factura`, { metodo: "POST", cuerpo: { ventaId } }); }
        catch (er) { setMsg({ t: `La factura se emitió, pero la orden no se pudo cerrar: ${(er as Error).message}`, tipo: "error" }); setCobrando(false); return; }
        onVolver();
      }} />;
  }
  return (
    <>
      <button className="enlace" onClick={onVolver}>← Volver a la lista</button>
      <h2>OT-{e.numero.padStart(4, "0")} · {e.placa}</h2>
      <p className="suave" style={{ marginTop: -8 }}>{e.marca} {e.modelo}{e.anio ? ` ${e.anio}` : ""}{e.propietario ? ` · ${e.propietario}` : ""}</p>
      <h3>Control de calidad</h3>
      {e.puntos.map((k) => (
        <label key={k} className="check" style={{ display: "block", margin: "6px 0" }}>
          <input type="checkbox" checked={calidad[k] === true} onChange={(ev) => setMarcas({ ...calidad, [k]: ev.target.checked })} /> {PUNTO[k] ?? k}
        </label>
      ))}
      {!completa && <p className="suave pequeno">Falta completar el control de calidad para poder entregar.</p>}
      <label className="campo" style={{ maxWidth: 420 }}><span>Garantía de la pintura</span><input value={garantiaTxt} placeholder="Ej.: 6 meses o 10,000 km · piezas repintadas" onChange={(ev) => setGarantia(ev.target.value)} /></label>
      <AnticiposOrden ordenId={id} editable={e.etapa !== "ENTREGADO"} onCambio={recargar} />
      <h3>Trabajos a cobrar</h3>
      {e.total ? (
        <>
          <Tabla filas={e.items} clave={(i, n) => `${i.servicio}${n}`} columnas={[{ titulo: "Servicio", valor: (i) => i.servicio }, { titulo: "Pieza", valor: (i) => i.pieza ?? "—" }, { titulo: "Importe", valor: (i) => rd(i.importe), der: true }]} />
          <div style={{ textAlign: "right" }}>
            <div>Subtotal <b>{rd(e.subtotal)}</b></div><div>ITBIS ({Number(e.itbisPct)} %) <b>{rd(e.itbis)}</b></div>
            <div style={{ fontSize: 20 }}>Total <b>{rd(e.total)}</b></div>
            <div className="suave">Anticipo sugerido: {rd(e.anticipo)}</div>
            <div>Anticipo recibido <b>{rd(e.anticipoRecibido)}</b></div>
            <div style={{ fontSize: 18 }}>Saldo a cobrar <b>{rd(e.saldo)}</b></div>
          </div>
        </>
      ) : <Aviso texto="Esta orden no viene de una cotización: no hay trabajos para facturar aquí." />}
      {!precioLibre && <Aviso texto="Para cobrar los trabajos de la cotización hace falta el permiso de precio libre en ventas." />}
      {msg && <Aviso texto={msg.t} tipo={msg.tipo} />}
      <div className="fila-acciones" style={{ marginTop: 12 }}>
        <button className="boton" onClick={async () => { try { await guardar(); setMsg({ t: "Control de calidad guardado", tipo: "ok" }); recargar(); } catch (er) { setMsg({ t: (er as Error).message, tipo: "error" }); } }}>Guardar control</button>
        {!servicio && <button className="boton" onClick={crearServicio}>Preparar facturación (una sola vez)</button>}
        <button className="boton primario" disabled={!completa || !presentacion || !e.total || !precioLibre || e.etapa !== "LISTO"} onClick={iniciarCobro}>Cobrar y entregar</button>
      </div>
    </>
  );
}

const FORMA_ANTICIPO: Record<string, string> = { EFECTIVO: "Efectivo", TRANSFERENCIA: "Transferencia", TARJETA: "Tarjeta", CHEQUE: "Cheque" };

/** Anticipos de una orden: lo que el cliente adelantó. Al cobrar, la factura lo descuenta como un pago ya recibido y solo se cobra el saldo. */
export function AnticiposOrden({ ordenId, editable, onCambio }: { ordenId: string; editable: boolean; onCambio?: () => void }) {
  const { datos, error, recargar } = useDatos<{ anticipos: Anticipo[]; recibido: string; formas: string[] }>(`/central/autopaint/ordenes/${ordenId}/anticipos`);
  const [monto, setMonto] = useState("");
  const [forma, setForma] = useState("EFECTIVO");
  const [ref, setRef] = useState("");
  const [msg, setMsg] = useState("");
  const agregar = async () => {
    const m = Number(monto);
    if (!(m > 0)) { setMsg("Escriba el monto del anticipo"); return; }
    setMsg("");
    try { await api(`/central/autopaint/ordenes/${ordenId}/anticipos`, { metodo: "POST", cuerpo: { monto: m, formaPago: forma, referencia: ref.trim() || null } }); setMonto(""); setRef(""); recargar(); onCambio?.(); }
    catch (er) { setMsg((er as Error).message); }
  };
  const anular = async (a: Anticipo) => {
    if (!window.confirm(`¿Anular el anticipo de ${rd(a.monto)}?`)) return;
    try { await api(`/central/autopaint/anticipos/${a.id}`, { metodo: "DELETE" }); recargar(); onCambio?.(); } catch (er) { setMsg((er as Error).message); }
  };
  return (
    <>
      <h3>Anticipos recibidos</h3>
      {error && <Aviso texto={error} />}
      <Tabla filas={datos?.anticipos ?? []} clave={(a) => a.id} vacio="Todavía no se ha recibido ningún anticipo"
        columnas={[
          { titulo: "Fecha", valor: (a) => new Date(a.fecha).toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" }) },
          { titulo: "Forma", valor: (a) => FORMA_ANTICIPO[a.formaPago] ?? a.formaPago },
          { titulo: "Referencia", valor: (a) => a.referencia ?? "—" },
          { titulo: "Monto", valor: (a) => rd(a.monto), der: true },
          ...(editable ? [{ titulo: "", valor: (a: Anticipo) => <button className="enlace" onClick={() => anular(a)}>Anular</button> }] : []),
        ]} />
      {editable && (
        <div className="fila-acciones" style={{ alignItems: "end", marginTop: 8 }}>
          <label className="campo" style={{ width: 130 }}><span>Monto (RD$)</span><input className="numero" inputMode="decimal" value={monto} onChange={(ev) => setMonto(ev.target.value.replace(/[^\d.]/g, ""))} /></label>
          <label className="campo"><span>Forma</span><select value={forma} onChange={(ev) => setForma(ev.target.value)}>{(datos?.formas ?? Object.keys(FORMA_ANTICIPO)).map((f) => <option key={f} value={f}>{FORMA_ANTICIPO[f] ?? f}</option>)}</select></label>
          <label className="campo"><span>Referencia (opcional)</span><input value={ref} maxLength={60} onChange={(ev) => setRef(ev.target.value)} /></label>
          <button className="boton" onClick={agregar}>Registrar anticipo</button>
        </div>
      )}
      {msg && <Aviso texto={msg} />}
      <p className="suave pequeno">Este registro no mueve dinero de la caja: anota lo que el cliente adelantó. Al cobrar y entregar, la factura lo toma como pago ya recibido.</p>
    </>
  );
}
