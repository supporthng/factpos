import { useMemo, useState } from "react";
import { api, rd, hoy } from "../api";
import { Aviso, Encabezado, SelectorProducto, useCatalogo, useDatos } from "../ui";
import { imprimirCarta } from "../impresion";
import { ETAPAS_TALLER, PIEZAS_TALLER, nombreEtapa } from "@factpos/compartido";
import { NuevaFactura, type BaseDuplicada, type ClienteB } from "./NuevaFactura";

/**
 * Taller de pintura y desabolladura (módulo TALLER · edición FactPOS Autopaint). El tablero muestra cada vehículo en su etapa: se recibe
 * (placa, kilometraje, combustible, daños y fotos), se cotiza por pieza, el cliente o la aseguradora aprueba, pasa por desabolladura,
 * preparación, pintura y pulido, y al quedar listo se avisa por WhatsApp y se cobra con una factura normal (con aseguradora: el deducible al
 * cliente y el resto a la aseguradora). La pintura y los materiales que se gastan salen del inventario y dan la ganancia de cada carro.
 */
interface Partida { id?: string; pieza: string; trabajoId: string; trabajo?: string; descripcion: string | null; precio: string; tecnicoId: string | null }
interface Orden {
  id: string; numero: string; etapa: string; placa: string; vehiculo: string; telefono: string | null; kilometraje: number | null; combustible: string | null;
  danos: string | null; notas: string | null; partidas: Partida[]; aseguradoraId: string | null; aseguradora: string | null; reclamo: string | null; deducible: string;
  promesa: string | null; aprobadaPor: string | null; tecnicoId: string | null; tecnico: string | null; sucursalId: string; ventaId: string | null; ventaSeguroId: string | null;
  clienteId: string | null; cliente: string | null; clienteDatos: ClienteB | null; aseguradoraDatos: ClienteB | null;
  recibidoEn: string; cotizadoEn: string | null; aprobadoEn: string | null; listoEn: string | null; entregadoEn: string | null; materiales: string; fotos: number;
}
interface Detalle extends Orden {
  listaMateriales: { id: string; productoId: string; producto: string; cantidad: string; costo: string; creadoEn: string }[];
  comisiones: { tecnicoId: string; tecnico: string; monto: string; pagadaEn: string | null }[];
}
interface Trabajo { id: string; nombre: string; clase: "TRABAJO" | "DEDUCIBLE"; presentacionId: string; comisionPct: string; activo: boolean }
interface Tecnico { id: string; nombre: string; oficio: string | null; telefono: string | null; activo: boolean }
interface Aseguradora { id: string; nombre: string; telefono: string | null; contacto: string | null; activo: boolean; clienteId: string | null; cliente: string | null; documento: string | null }
interface Config { trabajos: Trabajo[]; tecnicos: Tecnico[]; aseguradoras: Aseguradora[] }
interface Vehiculo { id: string; placa: string; marca: string | null; modelo: string | null; color: string | null; clienteId: string | null; cliente: string | null; telefono: string | null; trabajos: number }
interface Foto { id: string; momento: "RECIBIDO" | "PROCESO" | "ENTREGA"; nota: string | null; imagen: string; creadaEn: string }
type Avisar = (t: string, tipo?: "ok" | "error") => void;

const num = (v: string) => Number(String(v).replace(/[^\d.]/g, "")) || 0;
const totalDe = (o: { partidas: Partida[] }) => o.partidas.reduce((a, p) => a + Number(p.precio), 0);
const fecha = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo", day: "numeric", month: "short" }) : "");
const atrasada = (o: Orden) => !!o.promesa && o.promesa < hoy() && !["LISTO", "ENTREGADO", "CANCELADO"].includes(o.etapa);
const MOMENTOS = [["RECIBIDO", "Al recibirlo"], ["PROCESO", "Durante el trabajo"], ["ENTREGA", "Al entregarlo"]] as const;
const COMBUSTIBLE = ["VACIO", "1/4", "1/2", "3/4", "LLENO"] as const;
/** Teléfono dominicano de 10 dígitos → número internacional para wa.me */
const whatsapp = (tel: string, texto: string) => {
  const d = tel.replace(/\D/g, "");
  return `https://wa.me/${d.length === 10 ? `1${d}` : d}?text=${encodeURIComponent(texto)}`;
};
/** Foto reducida a 1280 px en JPEG (cabe en el límite de 400 KB) */
async function reducirFoto(archivo: File): Promise<string> {
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const escala = Math.min(1, 1280 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * escala)); c.height = Math.max(1, Math.round(img.height * escala));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.8, 0.68, 0.55, 0.42]) { const d = c.toDataURL("image/jpeg", q); if (d.length <= 390000) return d; }
    throw new Error("La foto es muy pesada");
  } finally { URL.revokeObjectURL(url); }
}

export function Taller() {
  const [pestana, setPestana] = useState<"tablero" | "ordenes" | "config" | "comisiones">("tablero");
  const [abierta, setAbierta] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ t: string; tipo: "ok" | "error" } | null>(null);
  const aviso: Avisar = (t, tipo = "ok") => setMsg({ t, tipo });
  const TABS = [["tablero", "Tablero"], ["ordenes", "Órdenes"], ["config", "Trabajos, técnicos y aseguradoras"], ["comisiones", "Comisiones"]] as const;
  if (abierta) return <OrdenTaller id={abierta} onCerrar={() => setAbierta(null)} />;
  return (
    <>
      <Encabezado titulo="Taller de pintura" descripcion="Reciba el vehículo con fotos, cotice por pieza, siga cada carro por sus etapas y cobre con una factura (con aseguradora: el deducible al cliente y el resto al seguro)." />
      {msg && <Aviso texto={msg.t} tipo={msg.tipo} />}
      <div className="fila-acciones" style={{ marginBottom: 10 }}>
        {TABS.map(([id, t]) => <button key={id} className={"boton" + (pestana === id ? " primario" : "")} onClick={() => { setPestana(id); setMsg(null); }}>{t}</button>)}
      </div>
      {pestana === "tablero" && <Tablero aviso={aviso} abrir={setAbierta} />}
      {pestana === "ordenes" && <Ordenes abrir={setAbierta} />}
      {pestana === "config" && <Configuracion aviso={aviso} />}
      {pestana === "comisiones" && <Comisiones aviso={aviso} />}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ Tablero
const COLUMNAS = [
  ["RECIBIDO", "Por cotizar"], ["COTIZADO", "Esperando aprobación"], ["APROBADO", "Aprobados"], ["DESABOLLADURA", "Desabolladura"],
  ["PREPARACION", "Preparación"], ["PINTURA", "Pintura"], ["PULIDO", "Pulido"], ["LISTO", "Listos"],
] as const;

function Tablero({ aviso, abrir }: { aviso: Avisar; abrir: (id: string) => void }) {
  const ordenes = useDatos<Orden[]>("/central/taller/ordenes?vista=ACTIVAS");
  const cfg = useDatos<Config>("/central/taller/config");
  const [nueva, setNueva] = useState(false);
  const lista = ordenes.datos ?? [];
  const sinTrabajos = cfg.datos && !cfg.datos.trabajos.length;
  return (
    <>
      <div className="fila-acciones" style={{ marginBottom: 10 }}>
        <button className="boton primario" onClick={() => setNueva(true)}>Recibir vehículo</button>
        <button className="boton" onClick={() => void ordenes.recargar()}>Actualizar</button>
        <span className="suave pequeno">{lista.length} en el taller{lista.filter(atrasada).length ? ` · ${lista.filter(atrasada).length} atrasados` : ""}</span>
      </div>
      {sinTrabajos && <Aviso tipo="info" texto="Antes de cotizar, cree los trabajos (desabolladura, pintura, pulido…) en «Trabajos, técnicos y aseguradoras»." />}
      <Aviso texto={ordenes.error} />
      <div style={{ display: "grid", gridAutoFlow: "column", gridAutoColumns: "minmax(230px, 1fr)", gap: 10, overflowX: "auto", paddingBottom: 8, alignItems: "start" }}>
        {COLUMNAS.map(([etapa, titulo]) => {
          const f = lista.filter((o) => o.etapa === etapa);
          return (
            <div key={etapa} className="panel" style={{ minWidth: 0, padding: 10 }}>
              <h4 style={{ margin: "0 0 8px" }}>{titulo} <span className="suave">({f.length})</span></h4>
              {!f.length && <p className="suave pequeno">Nada por aquí.</p>}
              {f.map((o) => (
                <button key={o.id} className="tarjeta" style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 8, cursor: "pointer", borderLeft: atrasada(o) ? "4px solid #dc2626" : undefined }} onClick={() => abrir(o.id)}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                    <b style={{ letterSpacing: 1 }}>{o.placa}</b><span className="suave pequeno">#{o.numero}</span>
                  </div>
                  <div className="pequeno">{o.vehiculo || "Vehículo"}</div>
                  {o.cliente && <div className="pequeno suave">{o.cliente}</div>}
                  <div className="pequeno" style={{ marginTop: 4 }}>
                    {o.partidas.length ? `${o.partidas.length} ${o.partidas.length === 1 ? "partida" : "partidas"} · ${rd(totalDe(o))}` : "Sin cotizar"}
                  </div>
                  {o.aseguradora && <div className="pequeno" style={{ color: "#1d4ed8" }}>🛡️ {o.aseguradora}{o.reclamo ? ` · ${o.reclamo}` : ""}</div>}
                  <div className="pequeno suave">{o.tecnico ? `👷 ${o.tecnico}` : ""}{o.promesa ? `${o.tecnico ? " · " : ""}${atrasada(o) ? "⚠️ " : ""}entrega ${fecha(o.promesa)}` : ""}</div>
                </button>
              ))}
            </div>
          );
        })}
      </div>
      {nueva && <RecibirVehiculo cfg={cfg.datos} onCerrar={() => setNueva(false)} onCreada={(id, n) => { setNueva(false); aviso(`Orden #${n} abierta.`); void ordenes.recargar(); abrir(id); }} />}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ Recibir vehículo
function RecibirVehiculo({ cfg, onCerrar, onCreada }: { cfg: Config | null; onCerrar: () => void; onCreada: (id: string, numero: string) => void }) {
  const { sucursales } = useCatalogo();
  const [placa, setPlaca] = useState("");
  const [encontrados, setEncontrados] = useState<Vehiculo[]>([]);
  const [veh, setVeh] = useState<Vehiculo | null>(null);
  const [cliente, setCliente] = useState<ClienteB | null>(null);
  const [bcli, setBcli] = useState(""); const [clis, setClis] = useState<ClienteB[]>([]);
  const [f, setF] = useState({ marca: "", modelo: "", color: "", telefono: "", kilometraje: "", combustible: "", danos: "", aseguradoraId: "", reclamo: "", deducible: "", promesa: "", tecnicoId: "" });
  const [sucursalId, setSucursalId] = useState(sucursales[0]?.id ?? "");
  const [msg, setMsg] = useState(""); const [guardando, setGuardando] = useState(false);
  const buscar = async (v: string) => {
    setPlaca(v); setVeh(null);
    if (v.trim().length < 2) return setEncontrados([]);
    try { setEncontrados(await api<Vehiculo[]>(`/central/taller/vehiculos?q=${encodeURIComponent(v.trim())}`)); } catch { setEncontrados([]); }
  };
  const elegir = (v: Vehiculo) => {
    setVeh(v); setPlaca(v.placa); setEncontrados([]);
    setF((x) => ({ ...x, marca: v.marca ?? "", modelo: v.modelo ?? "", color: v.color ?? "", telefono: v.telefono ?? "" }));
    if (v.clienteId) setCliente({ id: v.clienteId, nombre: v.cliente ?? "" } as ClienteB);
  };
  const buscarCliente = async (q: string) => {
    setBcli(q);
    if (q.trim().length < 2) return setClis([]);
    try { setClis((await api<ClienteB[]>(`/central/clientes?q=${encodeURIComponent(q.trim())}`)).slice(0, 6)); } catch { setClis([]); }
  };
  const crear = async () => {
    setMsg("");
    if (placa.trim().length < 3) return setMsg("Escriba la placa.");
    setGuardando(true);
    try {
      const v = await api<{ id: string }>("/central/taller/vehiculos", { metodo: "POST", cuerpo: { placa, marca: f.marca || null, modelo: f.modelo || null, color: f.color || null, clienteId: cliente?.id ?? veh?.clienteId ?? null } });
      const r = await api<{ id: string; numero: string }>("/central/taller/ordenes", { metodo: "POST", cuerpo: {
        vehiculoId: v.id, sucursalId: sucursalId || undefined, telefono: f.telefono.trim() || cliente?.telefono || null, kilometraje: f.kilometraje ? num(f.kilometraje) : null,
        combustible: f.combustible || null, danos: f.danos.trim() || null, aseguradoraId: f.aseguradoraId || null, reclamo: f.reclamo.trim() || null,
        deducible: f.aseguradoraId ? num(f.deducible) : 0, promesa: f.promesa || null, tecnicoId: f.tecnicoId || null } });
      onCreada(r.id, r.numero);
    } catch (e) { setMsg((e as Error).message); setGuardando(false); }
  };
  return (
    <div className="fondo-modal" onMouseDown={onCerrar}>
      <div className="modal" style={{ maxWidth: 720 }} onMouseDown={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>Recibir vehículo</h3>
        <Aviso texto={msg} />
        <label className="campo"><span>Placa</span>
          <input autoFocus value={placa} maxLength={14} style={{ textTransform: "uppercase" }} onChange={(e) => void buscar(e.target.value)} placeholder="A123456" /></label>
        {encontrados.length > 0 && <div className="desplegable" style={{ position: "static", marginBottom: 8 }}>{encontrados.map((v) => (
          <button key={v.id} onMouseDown={(e) => { e.preventDefault(); elegir(v); }}><b>{v.placa}</b> <span className="suave">{[v.marca, v.modelo, v.color].filter(Boolean).join(" ")}{v.cliente ? ` · ${v.cliente}` : ""} · {v.trabajos} trabajos</span></button>))}</div>}
        {veh && <p className="texto-ok pequeno">Vehículo conocido: {veh.trabajos} {veh.trabajos === 1 ? "trabajo anterior" : "trabajos anteriores"} en el taller.</p>}
        <div className="dos-col">
          <label className="campo"><span>Marca</span><input value={f.marca} maxLength={40} onChange={(e) => setF({ ...f, marca: e.target.value })} /></label>
          <label className="campo"><span>Modelo</span><input value={f.modelo} maxLength={40} onChange={(e) => setF({ ...f, modelo: e.target.value })} /></label>
          <label className="campo"><span>Color</span><input value={f.color} maxLength={30} onChange={(e) => setF({ ...f, color: e.target.value })} /></label>
          <label className="campo"><span>Cliente</span>
            {cliente ? <div className="en-linea"><b>{cliente.nombre}</b><button className="enlace" onClick={() => setCliente(null)}>cambiar</button></div>
              : <input value={bcli} placeholder="Buscar por nombre, cédula o RNC" onChange={(e) => void buscarCliente(e.target.value)} />}</label>
        </div>
        {!cliente && clis.length > 0 && <div className="desplegable" style={{ position: "static", marginBottom: 8 }}>{clis.map((c) => (
          <button key={c.id} onMouseDown={(e) => { e.preventDefault(); setCliente(c); setClis([]); setBcli(""); if (c.telefono && !f.telefono) setF({ ...f, telefono: c.telefono }); }}>{c.nombre} <span className="suave">{c.documento ?? ""}</span></button>))}</div>}
        <div className="dos-col">
          <label className="campo"><span>Teléfono para avisarle (WhatsApp)</span><input inputMode="tel" value={f.telefono} maxLength={30} onChange={(e) => setF({ ...f, telefono: e.target.value })} /></label>
          <label className="campo"><span>Kilometraje</span><input inputMode="numeric" value={f.kilometraje} onChange={(e) => setF({ ...f, kilometraje: e.target.value.replace(/\D/g, "") })} /></label>
          <label className="campo"><span>Combustible</span>
            <select value={f.combustible} onChange={(e) => setF({ ...f, combustible: e.target.value })}><option value="">—</option>{COMBUSTIBLE.map((c) => <option key={c} value={c}>{c === "VACIO" ? "Vacío" : c === "LLENO" ? "Lleno" : c}</option>)}</select></label>
          <label className="campo"><span>Fecha prometida de entrega</span><input type="date" value={f.promesa} onChange={(e) => setF({ ...f, promesa: e.target.value })} /></label>
          <label className="campo"><span>Encargado</span>
            <select value={f.tecnicoId} onChange={(e) => setF({ ...f, tecnicoId: e.target.value })}><option value="">Se asigna después</option>{(cfg?.tecnicos ?? []).filter((t) => t.activo).map((t) => <option key={t.id} value={t.id}>{t.nombre}{t.oficio ? ` · ${t.oficio}` : ""}</option>)}</select></label>
          {sucursales.length > 1 && <label className="campo"><span>Sucursal</span>
            <select value={sucursalId} onChange={(e) => setSucursalId(e.target.value)}>{sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>}
        </div>
        <label className="campo"><span>Daños y observaciones (golpes, rayones, piezas faltantes, objetos dentro…)</span><textarea rows={3} value={f.danos} maxLength={1000} onChange={(e) => setF({ ...f, danos: e.target.value })} /></label>
        <h4 style={{ margin: "10px 0 4px" }}>¿Lo paga una aseguradora?</h4>
        <div className="dos-col">
          <label className="campo"><span>Aseguradora</span>
            <select value={f.aseguradoraId} onChange={(e) => setF({ ...f, aseguradoraId: e.target.value })}><option value="">No, lo paga el cliente</option>{(cfg?.aseguradoras ?? []).filter((a) => a.activo).map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}</select></label>
          {f.aseguradoraId && <>
            <label className="campo"><span>Número de reclamo</span><input value={f.reclamo} maxLength={40} onChange={(e) => setF({ ...f, reclamo: e.target.value })} /></label>
            <label className="campo"><span>Deducible que paga el cliente (RD$)</span><input inputMode="decimal" value={f.deducible} onChange={(e) => setF({ ...f, deducible: e.target.value.replace(/[^\d.]/g, "") })} /></label>
          </>}
        </div>
        <p className="suave pequeno">Las fotos se agregan en la orden, después de abrirla.</p>
        <div className="fila-acciones">
          <button className="boton primario" disabled={guardando} onClick={() => void crear()}>{guardando ? "Guardando…" : "Abrir orden"}</button>
          <button className="boton" onClick={onCerrar}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ La orden
function OrdenTaller({ id, onCerrar }: { id: string; onCerrar: () => void }) {
  const det = useDatos<Detalle>(`/central/taller/ordenes/${id}`, [id]);
  const cfg = useDatos<Config>("/central/taller/config");
  const [msg, setMsg] = useState<{ t: string; tipo: "ok" | "error" } | null>(null);
  const aviso: Avisar = (t, tipo = "ok") => setMsg({ t, tipo });
  const [cobrando, setCobrando] = useState<{ para: "CLIENTE" | "SEGURO"; base: BaseDuplicada } | null>(null);
  const o = det.datos;
  if (!o) return <><div className="migas"><button className="enlace" onClick={onCerrar}>Taller de pintura</button></div><Aviso texto={det.error} /><p className="suave">Cargando…</p></>;
  const total = totalDe(o);
  const cerrada = o.etapa === "ENTREGADO" || o.etapa === "CANCELADO";
  const etapa = async (e: string, extra: Record<string, unknown> = {}, ok?: string) => {
    try { await api(`/central/taller/ordenes/${o.id}/etapa`, { metodo: "POST", cuerpo: { etapa: e, ...extra } }); aviso(ok ?? `Orden en ${nombreEtapa(e).toLowerCase()}.`); void det.recargar(); }
    catch (x) { aviso((x as Error).message, "error"); }
  };
  const aprobar = () => {
    const quien = prompt("¿Quién aprobó la cotización?", o.aseguradora ? `${o.aseguradora} · ajustador` : "El cliente");
    if (quien && quien.trim()) void etapa("APROBADO", { aprobadaPor: quien.trim() }, "Cotización aprobada: la orden pasa al taller.");
  };
  const cobrar = async (para: "CLIENTE" | "SEGURO") => {
    try {
      const r = await api<{ lineas: { presentacionId: string; nombre: string; precio: string }[]; notas: string }>(`/central/taller/ordenes/${o.id}/factura?para=${para}`);
      if (!r.lineas.length) return aviso("No hay nada que facturar a esa parte.", "error");
      const cliente = para === "SEGURO" ? o.aseguradoraDatos : o.clienteDatos;
      if (para === "SEGURO" && !cliente) return aviso("La aseguradora no tiene un cliente para facturarle: asígnelo en «Trabajos, técnicos y aseguradoras».", "error");
      setCobrando({ para, base: {
        tipo: para === "SEGURO" ? "E31" : "E32", notas: `${r.notas}${o.reclamo ? ` · reclamo ${o.reclamo}` : ""}`, cliente, tallerOrdenId: o.id,
        lineas: r.lineas.map((l) => ({ presentacionId: l.presentacionId, nombre: l.nombre, cantidad: "1", descuento: "", precio: l.precio })),
      } });
    } catch (e) { aviso((e as Error).message, "error"); }
  };
  if (cobrando) {
    return <NuevaFactura duplicarDe={cobrando.base} onCerrar={() => setCobrando(null)}
      onCreada={async (ventaId) => {
        try {
          const r = await api<{ entregada: boolean }>(`/central/taller/ordenes/${o.id}/factura`, { metodo: "POST", cuerpo: { ventaId, para: cobrando.para } });
          aviso(r.entregada ? `Orden #${o.numero} facturada y entregada.` : `Factura ${cobrando.para === "SEGURO" ? "a la aseguradora" : "al cliente"} emitida.`);
        } catch (e) { aviso(`La factura se emitió, pero no se pudo enlazar a la orden: ${(e as Error).message}`, "error"); }
        setCobrando(null); void det.recargar();
      }} />;
  }
  const imprimir = () => {
    const base = total / 1.18;
    void imprimirCarta({
      titulo: "COTIZACIÓN DE TALLER", numero: `#${o.numero}`,
      datos: [["Fecha", fecha(o.cotizadoEn ?? o.recibidoEn)], ["Vehículo", `${o.placa} · ${o.vehiculo}`], ...(o.promesa ? [["Entrega estimada", fecha(o.promesa)] as [string, string]] : []), ...(o.reclamo ? [["Reclamo", o.reclamo] as [string, string]] : [])],
      etiquetaCliente: "Cliente",
      cliente: { nombre: o.cliente ?? "Cliente", documento: o.clienteDatos?.documento ?? null, telefono: o.telefono, correo: o.clienteDatos?.correo ?? null },
      lineas: o.partidas.map((p) => ({ descripcion: `${p.trabajo ?? ""} · ${p.pieza}${p.descripcion ? ` (${p.descripcion})` : ""}`, cantidad: "1", precio: rd(Number(p.precio)), total: rd(Number(p.precio)) })),
      totales: [["Subtotal", rd(base)], ["ITBIS", rd(total - base)], ...(o.aseguradora && Number(o.deducible) > 0 ? [[`Deducible a cargo del cliente (${o.aseguradora})`, rd(Number(o.deducible))] as [string, string]] : [])],
      total: ["Total (ITBIS incluido)", rd(total)],
      notas: o.danos, pie: ["Precios sujetos a cambio si al desarmar aparecen daños ocultos (se cotizan aparte)."],
    }, o.sucursalId);
  };
  const ingreso = total / 1.18;
  const ganancia = ingreso - Number(o.materiales);
  const faltaCliente = !o.ventaId && (!o.aseguradoraId || Number(o.deducible) > 0);
  const faltaSeguro = !!o.aseguradoraId && !o.ventaSeguroId;
  const enTrabajo = ["APROBADO", "DESABOLLADURA", "PREPARACION", "PINTURA", "PULIDO"].includes(o.etapa);
  const SIGUIENTE: Record<string, string> = { APROBADO: "DESABOLLADURA", DESABOLLADURA: "PREPARACION", PREPARACION: "PINTURA", PINTURA: "PULIDO", PULIDO: "LISTO" };
  const nombre1 = o.cliente ? ` ${o.cliente.split(" ")[0]}` : "";
  return (
    <>
      <div className="migas"><button className="enlace" onClick={onCerrar}>Taller de pintura</button><span>/</span><span>Orden #{o.numero}</span></div>
      <Encabezado titulo={`${o.placa} · ${o.vehiculo || "Vehículo"}`} descripcion={`Orden #${o.numero} · ${nombreEtapa(o.etapa)}${o.cliente ? ` · ${o.cliente}` : ""}${o.aseguradora ? ` · 🛡️ ${o.aseguradora}` : ""}`}>
        {o.partidas.length > 0 && <button className="boton" onClick={imprimir}>Imprimir cotización / PDF</button>}
      </Encabezado>
      {msg && <Aviso texto={msg.t} tipo={msg.tipo} />}
      {/* Etapas */}
      <div className="panel" style={{ marginBottom: 12 }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
          {ETAPAS_TALLER.filter((e) => e.id !== "CANCELADO").map((e) => (
            <span key={e.id} className="pequeno" style={{ padding: "4px 10px", borderRadius: 999, background: e.id === o.etapa ? "var(--primario, #2563eb)" : "rgba(127,127,127,.12)", color: e.id === o.etapa ? "#fff" : undefined, fontWeight: e.id === o.etapa ? 700 : 400 }}>{e.nombre}</span>
          ))}
          {o.etapa === "CANCELADO" && <span className="pequeno" style={{ padding: "4px 10px", borderRadius: 999, background: "#dc2626", color: "#fff" }}>Cancelada</span>}
        </div>
        <div className="fila-acciones" style={{ flexWrap: "wrap" }}>
          {o.etapa === "RECIBIDO" && <button className="boton primario" disabled={!o.partidas.length} onClick={() => void etapa("COTIZADO", {}, "Cotización lista para enviar al cliente.")}>Cotización lista</button>}
          {o.etapa === "COTIZADO" && <>
            <button className="boton primario" onClick={aprobar}>Aprobada</button>
            {o.telefono && <a className="boton" target="_blank" rel="noreferrer" href={whatsapp(o.telefono, `Hola${nombre1}, le enviamos la cotización de su vehículo placa ${o.placa}:\n${o.partidas.map((p) => `• ${p.trabajo} · ${p.pieza}: ${rd(Number(p.precio))}`).join("\n")}\nTotal: ${rd(total)} (ITBIS incluido).${o.aseguradora && Number(o.deducible) > 0 ? `\nSu deducible con ${o.aseguradora}: ${rd(Number(o.deducible))}.` : ""}\n¿Nos confirma para empezar?`)}>Enviar cotización por WhatsApp</a>}
          </>}
          {enTrabajo && <>
            <button className="boton primario" onClick={() => void etapa(SIGUIENTE[o.etapa])}>{o.etapa === "PULIDO" ? "Terminado: listo para entregar" : `Pasar a ${nombreEtapa(SIGUIENTE[o.etapa]).toLowerCase()}`}</button>
            <select value="" onChange={(e) => e.target.value && void etapa(e.target.value)} aria-label="Mover a otra etapa">
              <option value="">Mover a otra etapa…</option>
              {["DESABOLLADURA", "PREPARACION", "PINTURA", "PULIDO", "LISTO"].filter((x) => x !== o.etapa).map((x) => <option key={x} value={x}>{nombreEtapa(x)}</option>)}
            </select>
          </>}
          {o.etapa === "LISTO" && <>
            <button className="boton" onClick={() => void etapa("PULIDO", {}, "La orden volvió a pulido.")}>Volver a pulido</button>
            {o.telefono && <a className="boton" target="_blank" rel="noreferrer" href={whatsapp(o.telefono, `Hola${nombre1}, su vehículo placa ${o.placa} ya está listo. ¡Lo esperamos para entregárselo!`)}>Avisar por WhatsApp</a>}
          </>}
          {(enTrabajo || o.etapa === "LISTO") && <>
            {faltaCliente && <button className="boton primario" onClick={() => void cobrar("CLIENTE")}>{o.aseguradoraId ? `Cobrar deducible al cliente (${rd(Number(o.deducible))})` : `Cobrar al cliente (${rd(total)})`}</button>}
            {faltaSeguro && <button className="boton primario" onClick={() => void cobrar("SEGURO")}>Facturar a {o.aseguradora} ({rd(total - Number(o.deducible))})</button>}
            {o.etapa === "LISTO" && !faltaCliente && !faltaSeguro && <button className="boton primario" onClick={async () => { try { await api(`/central/taller/ordenes/${o.id}/entregar`, { metodo: "POST", cuerpo: {} }); aviso("Vehículo entregado."); void det.recargar(); } catch (e) { aviso((e as Error).message, "error"); } }}>Entregar vehículo</button>}
          </>}
          {!cerrada && <button className="boton" onClick={() => confirm(`¿Cancelar la orden #${o.numero} (${o.placa})?`) && void etapa("CANCELADO", {}, "Orden cancelada.")}>Cancelar orden</button>}
        </div>
        {o.aprobadaPor && <p className="suave pequeno" style={{ margin: "8px 0 0" }}>Aprobada por {o.aprobadaPor}{o.aprobadoEn ? ` el ${fecha(o.aprobadoEn)}` : ""}.{o.ventaId ? " · Factura al cliente emitida." : ""}{o.ventaSeguroId ? " · Factura a la aseguradora emitida." : ""}</p>}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(420px,1fr))", gap: 12, alignItems: "start" }}>
        <Cotizacion o={o} cfg={cfg.datos} cerrada={cerrada || o.etapa === "LISTO"} aviso={aviso} recargar={() => void det.recargar()} />
        <DatosOrden o={o} cfg={cfg.datos} cerrada={cerrada} aviso={aviso} recargar={() => void det.recargar()} />
        <Fotos o={o} cerrada={cerrada} aviso={aviso} recargar={() => void det.recargar()} />
        <div className="panel" style={{ minWidth: 0 }}>
          <h3 style={{ marginTop: 0 }}>Materiales y ganancia</h3>
          <table className="tabla">
            <thead><tr><th>Material</th><th className="der">Cantidad</th><th className="der">Costo</th></tr></thead>
            <tbody>
              {o.listaMateriales.map((m) => <tr key={m.id}><td>{m.producto}</td><td className="der">{Number(m.cantidad)}</td><td className="der">{rd(Number(m.cantidad) * Number(m.costo))}</td></tr>)}
              {!o.listaMateriales.length && <tr><td colSpan={3} className="suave">Todavía no se ha anotado material.</td></tr>}
            </tbody>
          </table>
          {!cerrada && <AgregarMaterial ordenId={o.id} aviso={aviso} recargar={() => void det.recargar()} />}
          <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "2px 12px", marginTop: 10 }}>
            <span>Trabajo sin ITBIS</span><b className="der">{rd(ingreso)}</b>
            <span>Materiales</span><b className="der">− {rd(Number(o.materiales))}</b>
            <span>Ganancia estimada</span><b className="der" style={{ color: ganancia >= 0 ? "#15803d" : "#dc2626" }}>{rd(ganancia)}{ingreso > 0 ? ` (${Math.round((ganancia / ingreso) * 100)}%)` : ""}</b>
          </div>
          {o.comisiones.length > 0 && <p className="suave pequeno">Comisiones: {o.comisiones.map((k) => `${k.tecnico} ${rd(Number(k.monto))}${k.pagadaEn ? " (pagada)" : ""}`).join(" · ")}</p>}
        </div>
      </div>
    </>
  );
}

function Cotizacion({ o, cfg, cerrada, aviso, recargar }: { o: Detalle; cfg: Config | null; cerrada: boolean; aviso: Avisar; recargar: () => void }) {
  const trabajos = (cfg?.trabajos ?? []).filter((t) => t.clase === "TRABAJO" && t.activo);
  const [filas, setFilas] = useState<Partida[]>(() => o.partidas.map((p) => ({ ...p, precio: String(Number(p.precio)) })));
  const [cambiado, setCambiado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const total = filas.reduce((a, p) => a + num(p.precio), 0);
  const poner = (i: number, c: Partial<Partida>) => { setFilas((fs) => fs.map((f, j) => (j === i ? { ...f, ...c } : f))); setCambiado(true); };
  const guardar = async () => {
    setGuardando(true);
    try {
      await api(`/central/taller/ordenes/${o.id}/partidas`, { metodo: "PUT", cuerpo: { partidas: filas.map((p) => ({ id: p.id, pieza: p.pieza, trabajoId: p.trabajoId, descripcion: p.descripcion || null, precio: num(p.precio), tecnicoId: p.tecnicoId || null })) } });
      setCambiado(false); aviso("Cotización guardada."); recargar();
    } catch (e) { aviso((e as Error).message, "error"); }
    setGuardando(false);
  };
  return (
    <div className="panel" style={{ minWidth: 0, gridColumn: "1 / -1" }}>
      <h3 style={{ marginTop: 0 }}>Cotización por pieza</h3>
      <datalist id="piezas-taller">{PIEZAS_TALLER.map((p) => <option key={p} value={p} />)}</datalist>
      <table className="tabla">
        <thead><tr><th>Pieza</th><th>Trabajo</th><th>Detalle</th><th>Técnico</th><th className="der">Precio (ITBIS incl.)</th><th /></tr></thead>
        <tbody>
          {filas.map((p, i) => (
            <tr key={p.id ?? i}>
              <td><input list="piezas-taller" value={p.pieza} disabled={cerrada} maxLength={60} onChange={(e) => poner(i, { pieza: e.target.value })} /></td>
              <td><select value={p.trabajoId} disabled={cerrada} onChange={(e) => poner(i, { trabajoId: e.target.value })}>
                {!trabajos.some((t) => t.id === p.trabajoId) && <option value={p.trabajoId}>{p.trabajo ?? "—"}</option>}
                {trabajos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></td>
              <td><input value={p.descripcion ?? ""} disabled={cerrada} maxLength={200} placeholder="Opcional" onChange={(e) => poner(i, { descripcion: e.target.value })} /></td>
              <td><select value={p.tecnicoId ?? ""} disabled={cerrada} onChange={(e) => poner(i, { tecnicoId: e.target.value || null })}>
                <option value="">{o.tecnico ? `El encargado (${o.tecnico})` : "—"}</option>
                {(cfg?.tecnicos ?? []).filter((t) => t.activo || t.id === p.tecnicoId).map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></td>
              <td className="der" style={{ width: 130 }}><input className="numero" inputMode="decimal" value={p.precio} disabled={cerrada} onChange={(e) => poner(i, { precio: e.target.value.replace(/[^\d.]/g, "") })} /></td>
              <td>{!cerrada && <button className="enlace" aria-label="Quitar partida" onClick={() => { setFilas(filas.filter((_, j) => j !== i)); setCambiado(true); }}>✕</button>}</td>
            </tr>
          ))}
          {!filas.length && <tr><td colSpan={6} className="suave">Agregue las piezas que se van a trabajar.</td></tr>}
        </tbody>
        <tfoot><tr><th colSpan={4}>Total{o.aseguradora && Number(o.deducible) > 0 ? <span className="suave pequeno"> · deducible del cliente {rd(Number(o.deducible))} · aseguradora {rd(Math.max(0, total - Number(o.deducible)))}</span> : ""}</th><th className="der">{rd(total)}</th><th /></tr></tfoot>
      </table>
      {!cerrada && (
        <div className="fila-acciones" style={{ marginTop: 8 }}>
          <button className="boton" disabled={!trabajos.length} onClick={() => { setFilas([...filas, { pieza: "", trabajoId: trabajos[0]?.id ?? "", descripcion: null, precio: "", tecnicoId: null }]); setCambiado(true); }}>Agregar partida</button>
          <button className="boton primario" disabled={!cambiado || guardando} onClick={() => void guardar()}>{guardando ? "Guardando…" : "Guardar cotización"}</button>
          {!trabajos.length && <span className="suave pequeno">Cree los trabajos en «Trabajos, técnicos y aseguradoras».</span>}
        </div>
      )}
      {cerrada && o.etapa === "LISTO" && <p className="suave pequeno">La orden está lista: para cambiar la cotización, vuélvala a pulido.</p>}
    </div>
  );
}

function DatosOrden({ o, cfg, cerrada, aviso, recargar }: { o: Detalle; cfg: Config | null; cerrada: boolean; aviso: Avisar; recargar: () => void }) {
  const [f, setF] = useState({
    telefono: o.telefono ?? "", kilometraje: o.kilometraje != null ? String(o.kilometraje) : "", combustible: o.combustible ?? "", danos: o.danos ?? "",
    aseguradoraId: o.aseguradoraId ?? "", reclamo: o.reclamo ?? "", deducible: Number(o.deducible) ? String(Number(o.deducible)) : "", promesa: o.promesa ?? "", tecnicoId: o.tecnicoId ?? "", notas: o.notas ?? "",
  });
  const [cambiado, setCambiado] = useState(false);
  const poner = (c: Partial<typeof f>) => { setF({ ...f, ...c }); setCambiado(true); };
  const guardar = async () => {
    try {
      await api(`/central/taller/ordenes/${o.id}`, { metodo: "PUT", cuerpo: {
        telefono: f.telefono.trim() || null, kilometraje: f.kilometraje ? num(f.kilometraje) : null, combustible: f.combustible || null, danos: f.danos.trim() || null,
        aseguradoraId: f.aseguradoraId || null, reclamo: f.reclamo.trim() || null, deducible: f.aseguradoraId ? num(f.deducible) : 0, promesa: f.promesa || null, tecnicoId: f.tecnicoId || null, notas: f.notas.trim() || null } });
      setCambiado(false); aviso("Datos de la orden guardados."); recargar();
    } catch (e) { aviso((e as Error).message, "error"); }
  };
  return (
    <div className="panel" style={{ minWidth: 0 }}>
      <h3 style={{ marginTop: 0 }}>Recepción y datos</h3>
      <p className="suave pequeno" style={{ marginTop: 0 }}>Recibido el {fecha(o.recibidoEn)}{o.cliente ? ` · ${o.cliente}` : ""}</p>
      <fieldset disabled={cerrada} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="dos-col">
          <label className="campo"><span>Teléfono (WhatsApp)</span><input value={f.telefono} maxLength={30} onChange={(e) => poner({ telefono: e.target.value })} /></label>
          <label className="campo"><span>Kilometraje</span><input inputMode="numeric" value={f.kilometraje} onChange={(e) => poner({ kilometraje: e.target.value.replace(/\D/g, "") })} /></label>
          <label className="campo"><span>Combustible</span><select value={f.combustible} onChange={(e) => poner({ combustible: e.target.value })}><option value="">—</option>{COMBUSTIBLE.map((c) => <option key={c} value={c}>{c === "VACIO" ? "Vacío" : c === "LLENO" ? "Lleno" : c}</option>)}</select></label>
          <label className="campo"><span>Fecha prometida</span><input type="date" value={f.promesa} onChange={(e) => poner({ promesa: e.target.value })} /></label>
          <label className="campo"><span>Encargado</span><select value={f.tecnicoId} onChange={(e) => poner({ tecnicoId: e.target.value })}><option value="">—</option>{(cfg?.tecnicos ?? []).filter((t) => t.activo || t.id === f.tecnicoId).map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label>
          <label className="campo"><span>Aseguradora</span><select value={f.aseguradoraId} disabled={!!o.ventaId || !!o.ventaSeguroId} onChange={(e) => poner({ aseguradoraId: e.target.value })}><option value="">Lo paga el cliente</option>{(cfg?.aseguradoras ?? []).filter((a) => a.activo || a.id === f.aseguradoraId).map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}</select></label>
          {f.aseguradoraId && <>
            <label className="campo"><span>Reclamo</span><input value={f.reclamo} maxLength={40} onChange={(e) => poner({ reclamo: e.target.value })} /></label>
            <label className="campo"><span>Deducible (RD$)</span><input inputMode="decimal" value={f.deducible} disabled={!!o.ventaId} onChange={(e) => poner({ deducible: e.target.value.replace(/[^\d.]/g, "") })} /></label>
          </>}
        </div>
        <label className="campo"><span>Daños y observaciones</span><textarea rows={3} value={f.danos} maxLength={1000} onChange={(e) => poner({ danos: e.target.value })} /></label>
        <label className="campo"><span>Notas internas</span><input value={f.notas} maxLength={1000} onChange={(e) => poner({ notas: e.target.value })} /></label>
      </fieldset>
      {!cerrada && <button className="boton primario" disabled={!cambiado} onClick={() => void guardar()}>Guardar datos</button>}
    </div>
  );
}

function Fotos({ o, cerrada, aviso, recargar }: { o: Detalle; cerrada: boolean; aviso: Avisar; recargar: () => void }) {
  const fotos = useDatos<Foto[]>(`/central/taller/ordenes/${o.id}/fotos`, [o.id, o.fotos]);
  const [momento, setMomento] = useState<Foto["momento"]>(o.etapa === "RECIBIDO" ? "RECIBIDO" : o.etapa === "LISTO" ? "ENTREGA" : "PROCESO");
  const [subiendo, setSubiendo] = useState(false);
  const [grande, setGrande] = useState<Foto | null>(null);
  const subir = async (archivos: FileList | null) => {
    if (!archivos?.length) return;
    setSubiendo(true);
    try {
      for (const a of Array.from(archivos)) await api(`/central/taller/ordenes/${o.id}/fotos`, { metodo: "POST", cuerpo: { momento, imagen: await reducirFoto(a) } });
      aviso(archivos.length === 1 ? "Foto agregada." : `${archivos.length} fotos agregadas.`); recargar(); void fotos.recargar();
    } catch (e) { aviso((e as Error).message, "error"); }
    setSubiendo(false);
  };
  return (
    <div className="panel" style={{ minWidth: 0 }}>
      <h3 style={{ marginTop: 0 }}>Fotos del vehículo</h3>
      {MOMENTOS.map(([m, titulo]) => {
        const f = (fotos.datos ?? []).filter((x) => x.momento === m);
        if (!f.length) return null;
        return (
          <div key={m} style={{ marginBottom: 8 }}>
            <p className="pequeno" style={{ margin: "0 0 4px" }}><b>{titulo}</b> <span className="suave">({f.length})</span></p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(96px,1fr))", gap: 6 }}>
              {f.map((x) => <button key={x.id} style={{ padding: 0, border: 0, background: "none", cursor: "zoom-in" }} onClick={() => setGrande(x)}><img src={x.imagen} alt={titulo} style={{ width: "100%", aspectRatio: "4/3", objectFit: "cover", borderRadius: 6 }} /></button>)}
            </div>
          </div>
        );
      })}
      {!fotos.datos?.length && <p className="suave pequeno">Tome fotos al recibirlo: protegen al taller si el cliente reclama un golpe que ya traía.</p>}
      {!cerrada && (
        <div className="en-linea" style={{ gap: 8, flexWrap: "wrap" }}>
          <select value={momento} onChange={(e) => setMomento(e.target.value as Foto["momento"])} style={{ width: "auto", flex: "none" }}>{MOMENTOS.map(([m, t]) => <option key={m} value={m}>{t}</option>)}</select>
          <label className="boton primario" style={{ cursor: "pointer" }}>{subiendo ? "Subiendo…" : "Agregar fotos"}
            <input type="file" accept="image/*" capture="environment" multiple hidden disabled={subiendo} onChange={(e) => { void subir(e.target.files); e.target.value = ""; }} /></label>
        </div>
      )}
      {grande && (
        <div className="fondo-modal" onMouseDown={() => setGrande(null)}>
          <div className="modal" style={{ maxWidth: 960 }} onMouseDown={(e) => e.stopPropagation()}>
            <img src={grande.imagen} alt="Foto del vehículo" style={{ width: "100%", borderRadius: 8 }} />
            <div className="fila-acciones" style={{ marginTop: 8 }}>
              {!cerrada && <button className="boton" onClick={async () => { if (!confirm("¿Borrar esta foto?")) return; try { await api(`/central/taller/ordenes/${o.id}/fotos/${grande.id}`, { metodo: "DELETE" }); setGrande(null); recargar(); void fotos.recargar(); } catch (e) { aviso((e as Error).message, "error"); } }}>Borrar foto</button>}
              <button className="boton primario" onClick={() => setGrande(null)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AgregarMaterial({ ordenId, aviso, recargar }: { ordenId: string; aviso: Avisar; recargar: () => void }) {
  const [pid, setPid] = useState(""); const [cant, setCant] = useState("");
  const agregar = async () => {
    try { await api(`/central/taller/ordenes/${ordenId}/materiales`, { metodo: "POST", cuerpo: { productoId: pid, cantidad: num(cant) } }); setPid(""); setCant(""); aviso("Material anotado: salió del inventario."); recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
  };
  return (
    <div style={{ marginTop: 8 }}>
      <SelectorProducto valor={pid} onCambio={setPid} placeholder="Buscar pintura, masilla, lija…" />
      <div className="en-linea" style={{ gap: 8, marginTop: 6 }}>
        <input className="numero" inputMode="decimal" placeholder="Cantidad" value={cant} style={{ width: 120, flex: "none" }} onChange={(e) => setCant(e.target.value.replace(/[^\d.]/g, ""))} />
        <button className="boton" disabled={!pid || !num(cant)} onClick={() => void agregar()}>Anotar material</button>
      </div>
      <p className="suave pequeno" style={{ margin: "4px 0 0" }}>La cantidad va en la unidad del producto (galón, litro, unidad…). Sale del inventario de la sucursal.</p>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ Órdenes (historial)
function Ordenes({ abrir }: { abrir: (id: string) => void }) {
  const [vista, setVista] = useState<"ACTIVAS" | "ENTREGADAS" | "TODAS">("ENTREGADAS");
  const [q, setQ] = useState("");
  const lista = useDatos<Orden[]>(`/central/taller/ordenes?vista=${vista}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`, [vista, q]);
  return (
    <div className="panel">
      <div className="dos-col">
        <label className="campo"><span>Mostrar</span><select value={vista} onChange={(e) => setVista(e.target.value as typeof vista)}><option value="ACTIVAS">En el taller</option><option value="ENTREGADAS">Entregadas</option><option value="TODAS">Todas</option></select></label>
        <label className="campo"><span>Buscar</span><input value={q} placeholder="Placa, cliente o número" onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      <Aviso texto={lista.error} />
      <table className="tabla">
        <thead><tr><th>#</th><th>Placa</th><th>Vehículo</th><th>Cliente</th><th>Etapa</th><th>Recibido</th><th className="der">Total</th></tr></thead>
        <tbody>
          {(lista.datos ?? []).map((o) => (
            <tr key={o.id} style={{ cursor: "pointer" }} onClick={() => abrir(o.id)}>
              <td>{o.numero}</td><td><b>{o.placa}</b></td><td>{o.vehiculo}</td><td>{o.cliente ?? ""}{o.aseguradora ? <span className="suave"> · {o.aseguradora}</span> : ""}</td>
              <td>{nombreEtapa(o.etapa)}</td><td>{fecha(o.recibidoEn)}</td><td className="der">{rd(totalDe(o))}</td>
            </tr>
          ))}
          {!lista.datos?.length && <tr><td colSpan={7} className="suave">No hay órdenes.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ Configuración
function Configuracion({ aviso }: { aviso: Avisar }) {
  const cfg = useDatos<Config>("/central/taller/config");
  const ir = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); aviso(ok); void cfg.recargar(); window.dispatchEvent(new Event("factpos:catalogo")); } catch (e) { aviso((e as Error).message, "error"); } };
  const [nt, setNt] = useState(""); const [pct, setPct] = useState("");
  const [tec, setTec] = useState({ nombre: "", oficio: "", telefono: "" });
  const [ase, setAse] = useState({ nombre: "", contacto: "", telefono: "" });
  const [aseCli, setAseCli] = useState<ClienteB | null>(null); const [bcli, setBcli] = useState(""); const [clis, setClis] = useState<ClienteB[]>([]);
  const d = cfg.datos;
  const buscarCliente = async (q: string) => {
    setBcli(q);
    if (q.trim().length < 2) return setClis([]);
    try { setClis((await api<ClienteB[]>(`/central/clientes?q=${encodeURIComponent(q.trim())}`)).slice(0, 6)); } catch { setClis([]); }
  };
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: 12, alignItems: "start" }}>
      <div className="panel" style={{ minWidth: 0 }}>
        <h3 style={{ marginTop: 0 }}>Trabajos</h3>
        <p className="suave pequeno" style={{ marginTop: 0 }}>Lo que se cotiza en cada pieza. El precio lo pone cada cotización; la comisión es el % del precio que gana el técnico.</p>
        {d && !d.trabajos.length && <button className="boton primario" onClick={() => void ir(() => api("/central/taller/trabajos/basicos", { metodo: "POST", cuerpo: {} }), "Trabajos básicos creados.")}>Crear los trabajos básicos</button>}
        {(d?.trabajos ?? []).map((t) => (
          <div key={t.id} className="en-linea" style={{ justifyContent: "space-between", marginBottom: 6, opacity: t.activo ? 1 : 0.6, gap: 8 }}>
            <span>{t.nombre}{t.clase === "DEDUCIBLE" ? <span className="suave"> · deducible</span> : ""}</span>
            <span className="en-linea" style={{ gap: 6 }}>
              {t.clase === "TRABAJO" && <><input className="numero" style={{ width: 70, flex: "none" }} defaultValue={Number(t.comisionPct) || ""} placeholder="0" aria-label="Comisión %"
                onBlur={(e) => num(e.target.value) !== Number(t.comisionPct) && void ir(() => api(`/central/taller/trabajos/${t.id}`, { metodo: "PUT", cuerpo: { nombre: t.nombre, clase: t.clase, comisionPct: num(e.target.value), activo: t.activo } }), "Comisión guardada.")} /><span className="suave pequeno">%</span></>}
              <button className="boton" onClick={() => void ir(() => api(`/central/taller/trabajos/${t.id}`, { metodo: "PUT", cuerpo: { nombre: t.nombre, clase: t.clase, comisionPct: Number(t.comisionPct), activo: !t.activo } }), t.activo ? "Trabajo desactivado." : "Trabajo activado.")}>{t.activo ? "Desactivar" : "Activar"}</button>
            </span>
          </div>
        ))}
        <div className="dos-col">
          <label className="campo"><span>Nuevo trabajo</span><input value={nt} maxLength={60} placeholder="Barnizado, Fibra de vidrio…" onChange={(e) => setNt(e.target.value)} /></label>
          <label className="campo"><span>Comisión %</span><input inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^\d.]/g, ""))} /></label>
        </div>
        <button className="boton" onClick={() => void ir(async () => { await api("/central/taller/trabajos", { metodo: "POST", cuerpo: { nombre: nt, comisionPct: num(pct) } }); setNt(""); setPct(""); }, "Trabajo creado.")}>Agregar trabajo</button>
      </div>
      <div className="panel" style={{ minWidth: 0 }}>
        <h3 style={{ marginTop: 0 }}>Técnicos</h3>
        {(d?.tecnicos ?? []).map((t) => (
          <div key={t.id} className="en-linea" style={{ justifyContent: "space-between", marginBottom: 6, opacity: t.activo ? 1 : 0.6 }}>
            <span>{t.nombre}{t.oficio ? <span className="suave"> · {t.oficio}</span> : ""}</span>
            <button className="boton" onClick={() => void ir(() => api(`/central/taller/tecnicos/${t.id}`, { metodo: "PUT", cuerpo: { nombre: t.nombre, oficio: t.oficio, telefono: t.telefono, activo: !t.activo } }), t.activo ? "Técnico desactivado." : "Técnico activado.")}>{t.activo ? "Desactivar" : "Activar"}</button>
          </div>
        ))}
        <div className="dos-col">
          <label className="campo"><span>Nombre</span><input value={tec.nombre} maxLength={80} onChange={(e) => setTec({ ...tec, nombre: e.target.value })} /></label>
          <label className="campo"><span>Oficio</span><input list="oficios-taller" value={tec.oficio} maxLength={40} onChange={(e) => setTec({ ...tec, oficio: e.target.value })} /></label>
          <label className="campo"><span>Teléfono (opcional)</span><input value={tec.telefono} maxLength={30} onChange={(e) => setTec({ ...tec, telefono: e.target.value })} /></label>
        </div>
        <datalist id="oficios-taller">{["Desabollador", "Pintor", "Preparador", "Pulidor", "Mecánico", "Ayudante"].map((x) => <option key={x} value={x} />)}</datalist>
        <button className="boton" onClick={() => void ir(async () => { await api("/central/taller/tecnicos", { metodo: "POST", cuerpo: { nombre: tec.nombre, oficio: tec.oficio || null, telefono: tec.telefono || null } }); setTec({ nombre: "", oficio: "", telefono: "" }); }, "Técnico agregado.")}>Agregar técnico</button>
      </div>
      <div className="panel" style={{ minWidth: 0 }}>
        <h3 style={{ marginTop: 0 }}>Aseguradoras</h3>
        <p className="suave pequeno" style={{ marginTop: 0 }}>Asígnele el cliente (con su RNC) a quien se le factura lo que cubre el seguro.</p>
        {(d?.aseguradoras ?? []).map((a) => (
          <div key={a.id} className="en-linea" style={{ justifyContent: "space-between", marginBottom: 6, opacity: a.activo ? 1 : 0.6 }}>
            <span>{a.nombre}<span className="suave">{a.cliente ? ` · factura a ${a.cliente}${a.documento ? ` (${a.documento})` : ""}` : " · sin cliente para facturar"}</span></span>
            <button className="boton" onClick={() => void ir(() => api(`/central/taller/aseguradoras/${a.id}`, { metodo: "PUT", cuerpo: { nombre: a.nombre, clienteId: a.clienteId, telefono: a.telefono, contacto: a.contacto, activo: !a.activo } }), a.activo ? "Aseguradora desactivada." : "Aseguradora activada.")}>{a.activo ? "Desactivar" : "Activar"}</button>
          </div>
        ))}
        <div className="dos-col">
          <label className="campo"><span>Nombre</span><input value={ase.nombre} maxLength={80} placeholder="Seguros Universal, La Colonial…" onChange={(e) => setAse({ ...ase, nombre: e.target.value })} /></label>
          <label className="campo"><span>Contacto (ajustador)</span><input value={ase.contacto} maxLength={80} onChange={(e) => setAse({ ...ase, contacto: e.target.value })} /></label>
          <label className="campo"><span>Teléfono</span><input value={ase.telefono} maxLength={30} onChange={(e) => setAse({ ...ase, telefono: e.target.value })} /></label>
          <label className="campo"><span>Cliente para facturar</span>
            {aseCli ? <div className="en-linea"><b>{aseCli.nombre}</b><button className="enlace" onClick={() => setAseCli(null)}>cambiar</button></div>
              : <input value={bcli} placeholder="Buscar por nombre o RNC" onChange={(e) => void buscarCliente(e.target.value)} />}</label>
        </div>
        {!aseCli && clis.length > 0 && <div className="desplegable" style={{ position: "static", marginBottom: 8 }}>{clis.map((c) => (
          <button key={c.id} onMouseDown={(e) => { e.preventDefault(); setAseCli(c); setClis([]); setBcli(""); }}>{c.nombre} <span className="suave">{c.documento ?? ""}</span></button>))}</div>}
        <button className="boton" onClick={() => void ir(async () => { await api("/central/taller/aseguradoras", { metodo: "POST", cuerpo: { nombre: ase.nombre, contacto: ase.contacto || null, telefono: ase.telefono || null, clienteId: aseCli?.id ?? null } }); setAse({ nombre: "", contacto: "", telefono: "" }); setAseCli(null); }, "Aseguradora agregada.")}>Agregar aseguradora</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ Comisiones
function Comisiones({ aviso }: { aviso: Avisar }) {
  const h = hoy();
  const [desde, setDesde] = useState(h.slice(0, 8) + "01");
  const [hasta, setHasta] = useState(h);
  const lista = useDatos<{ tecnicoId: string; tecnico: string; oficio: string | null; ordenes: number; total: string; pendiente: string }[]>(`/central/taller/comisiones?desde=${desde}&hasta=${hasta}`, [desde, hasta]);
  const filas = lista.datos ?? [];
  const totales = useMemo(() => filas.reduce((a, f) => ({ ordenes: a.ordenes + f.ordenes, total: a.total + Number(f.total), pendiente: a.pendiente + Number(f.pendiente) }), { ordenes: 0, total: 0, pendiente: 0 }), [filas]);
  const liquidar = async (f: { tecnicoId: string; tecnico: string; pendiente: string }) => {
    if (!confirm(`Marcar como pagado lo pendiente de ${f.tecnico} (${rd(Number(f.pendiente))}) hasta el ${hasta.split("-").reverse().join("/")}?\n\nEl pago en sí se hace fuera del sistema.`)) return;
    try { const r = await api<{ ordenes: number; total: string }>("/central/taller/comisiones/liquidar", { metodo: "POST", cuerpo: { tecnicoId: f.tecnicoId, hasta } }); aviso(`Liquidado: ${r.ordenes} órdenes por ${rd(Number(r.total))}.`); void lista.recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
  };
  return (
    <div className="panel">
      <div className="dos-col">
        <label className="campo"><span>Desde</span><input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label className="campo"><span>Hasta</span><input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
      </div>
      <Aviso texto={lista.error} />
      <table className="tabla">
        <thead><tr><th>Técnico</th><th className="der">Órdenes</th><th className="der">Comisión</th><th className="der">Pendiente de pago</th><th /></tr></thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.tecnicoId}><td>{f.tecnico}{f.oficio ? <span className="suave"> · {f.oficio}</span> : ""}</td><td className="der">{f.ordenes}</td><td className="der">{rd(Number(f.total))}</td><td className="der">{rd(Number(f.pendiente))}</td>
              <td className="der">{Number(f.pendiente) > 0 && <button className="boton" onClick={() => void liquidar(f)}>Marcar pagado</button>}</td></tr>
          ))}
          {!filas.length && <tr><td colSpan={5} className="suave">No hay órdenes terminadas en esas fechas.</td></tr>}
        </tbody>
        {filas.length > 0 && <tfoot><tr><th>Total</th><th className="der">{totales.ordenes}</th><th className="der">{rd(totales.total)}</th><th className="der">{rd(totales.pendiente)}</th><th /></tr></tfoot>}
      </table>
      <p className="suave pequeno">La comisión se acumula cuando la orden queda «Lista»: es el % de cada trabajo sobre el precio de las partidas que hizo cada técnico (o el encargado).</p>
    </div>
  );
}
