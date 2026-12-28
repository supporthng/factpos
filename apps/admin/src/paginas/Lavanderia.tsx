import { useState } from "react";
import { esCode128B, svgCode128 } from "@factpos/compartido";
import { api } from "../api";
import { Aviso, Encabezado, useCatalogo, useDatos } from "../ui";
import { empresaParaImprimir, imprimirHtml } from "../impresion";
import { NuevaFactura, type BaseDuplicada, type ClienteB } from "./NuevaFactura";

/**
 * Lavandería y tintorería (módulo LAVANDERIA). Se recibe la ropa con un ticket numerado y fecha prometida, el trabajo pasa por
 * recibido, en proceso y listo, se avisa al cliente por WhatsApp y se cobra con una factura normal al entregar.
 * El precio sale del catálogo: cada servicio (por prenda o por libra) es un producto de tipo servicio.
 */
type Estado = "RECIBIDO" | "EN_PROCESO" | "LISTO" | "ENTREGADO" | "CANCELADO";
interface Linea { servicioId: string; servicio: string; unidad: "PRENDA" | "LIBRA" | "KILO"; presentacionId: string; cantidad: number }
interface Orden {
  id: string; numero: string; estado: Estado; cliente: string; telefono: string | null; lineas: Linea[]; prendas: number; notas: string | null; ventaId: string | null;
  abonado: string; enCaja: boolean; totalEstimado: string | null; prometidaPara: string; sucursalId: string; clienteDatos: ClienteB | null; entradaEn: string; listoEn: string | null;
}
interface Servicio { id: string; nombre: string; unidad: "PRENDA" | "LIBRA" | "KILO"; presentacionId: string; diasEntrega: number; activo: boolean; precio: string | null }
const UNIDAD: Record<string, [string, string]> = { PRENDA: ["prenda", "prendas"], LIBRA: ["libra", "libras"], KILO: ["kilo", "kilos"] };
const cant = (l: { cantidad: number; unidad: string }) => `${l.cantidad} ${UNIDAD[l.unidad]?.[l.cantidad === 1 ? 0 : 1] ?? l.unidad}`;
const num = (v: string) => Number(v.replace(/[^\d.]/g, "")) || 0;
const fechaCorta = (iso: string) => { const [a, m, d] = iso.split("-"); return `${d}/${m}/${a}`; };
const hoyRD = () => new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
/** Teléfono dominicano de 10 dígitos → número internacional para wa.me */
const whatsapp = (tel: string, texto: string) => {
  const d = tel.replace(/\D/g, "");
  return `https://wa.me/${d.length === 10 ? `1${d}` : d}?text=${encodeURIComponent(texto)}`;
};

export function Lavanderia() {
  const [pestana, setPestana] = useState<"trabajos" | "servicios">("trabajos");
  const [msg, setMsg] = useState<{ t: string; tipo: "ok" | "error" } | null>(null);
  const aviso = (t: string, tipo: "ok" | "error" = "ok") => setMsg({ t, tipo });
  return (
    <>
      <Encabezado titulo="Lavandería" descripcion="Reciba la ropa con su ticket y fecha de entrega, avance el trabajo, avise al cliente cuando esté lista y cobre al entregar." />
      {msg && <Aviso texto={msg.t} tipo={msg.tipo} />}
      <div className="fila-acciones" style={{ marginBottom: 10 }}>
        {([["trabajos", "Trabajos"], ["servicios", "Servicios y precios"]] as const).map(([id, t]) =>
          <button key={id} className={"boton" + (pestana === id ? " primario" : "")} onClick={() => { setPestana(id); setMsg(null); }}>{t}</button>)}
      </div>
      {pestana === "trabajos" ? <Trabajos aviso={aviso} /> : <Servicios aviso={aviso} />}
    </>
  );
}

/** Ticket de recibo de 80 mm: número con código de barras, cliente, lo recibido y cuándo se entrega */
async function imprimirTicket(o: Orden) {
  const e = await empresaParaImprimir(o.sucursalId);
  const codigo = `LAV-${o.numero}`;
  const barras = esCode128B(codigo) ? svgCode128(codigo, 2, 50).replace(/width="\d+" height="\d+"/, 'width="100%" height="50"') : "";
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  await imprimirHtml(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:80mm auto;margin:3mm}body{font:12px Arial,sans-serif;width:74mm;margin:0}
    h1{font-size:15px;margin:4px 0;text-align:center}.c{text-align:center}.n{font-size:26px;font-weight:700;text-align:center;margin:4px 0}ul{margin:4px 0 4px 16px;padding:0}.s{font-size:10px;color:#444;text-align:center}</style></head><body>
    <div class="c"><b>${esc(e.nombre ?? "")}</b></div><h1>RECIBO DE ROPA</h1><div class="n">#${o.numero}</div>
    <div><b>${esc(o.cliente)}</b>${o.telefono ? ` · ${esc(o.telefono)}` : ""}</div>
    <div>Recibida: ${fechaCorta(o.entradaEn.slice(0, 10))}</div><div>Entrega prometida: <b>${fechaCorta(o.prometidaPara)}</b></div>
    <ul>${o.lineas.map((l) => `<li>${esc(l.servicio)} · ${cant(l)}</li>`).join("")}</ul>
    ${o.totalEstimado ? `<div>Total estimado: <b>RD$ ${Number(o.totalEstimado).toFixed(2)}</b></div>` : ""}${Number(o.abonado) > 0 ? `<div>Abonado: <b>RD$ ${Number(o.abonado).toFixed(2)}</b>${o.totalEstimado ? ` · Resta: <b>RD$ ${Math.max(0, Number(o.totalEstimado) - Number(o.abonado)).toFixed(2)}</b>` : ""}</div>` : ""}
    ${o.prendas ? `<div>Piezas recibidas: <b>${o.prendas}</b></div>` : ""}${o.notas ? `<div>Nota: ${esc(o.notas)}</div>` : ""}
    <div style="margin-top:6px">${barras}</div><div class="c">${codigo}</div>
    <p class="s">Presente este ticket para retirar su ropa. Verifique sus prendas al recibirlas.</p></body></html>`);
}

/** Etiquetas por prenda (una por pieza recibida, o una sola si no se contó): número de orden, cliente y fecha, para pegar o prender a cada prenda */
async function imprimirEtiquetas(o: Orden) {
  const n = Math.max(1, o.prendas || 1);
  const codigo = `LAV-${o.numero}`;
  const barras = esCode128B(codigo) ? svgCode128(codigo, 1, 30).replace(/width="\d+" height="\d+"/, 'width="100%" height="30"') : "";
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const una = (i: number) => `<div class="e"><div class="n">#${o.numero} <small>${i}/${n}</small></div><div>${esc(o.cliente.slice(0, 26))}</div>
    <div class="s">Entrega ${fechaCorta(o.prometidaPara)}</div>${barras}</div>`;
  await imprimirHtml(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:50mm 30mm;margin:1mm}body{font:10px Arial,sans-serif;margin:0}
    .e{width:48mm;height:28mm;overflow:hidden;page-break-after:always}.n{font-size:18px;font-weight:700}.n small{font-size:10px;font-weight:400}.s{font-size:9px;color:#333}</style></head><body>
    ${Array.from({ length: n }, (_, i) => una(i + 1)).join("")}</body></html>`);
}

/** Días que lleva lista sin que la recojan */
const diasLista = (o: Orden) => (o.listoEn ? Math.floor((Date.now() - new Date(o.listoEn).getTime()) / 86400e3) : 0);

function Trabajos({ aviso }: { aviso: (t: string, tipo?: "ok" | "error") => void }) {
  const [buscar, setBuscar] = useState("");
  const ordenes = useDatos<Orden[]>(`/central/lavanderia/ordenes?estado=ACTIVAS${buscar.trim() ? `&buscar=${encodeURIComponent(buscar.trim())}` : ""}`);
  const [nueva, setNueva] = useState(false);
  const [cobrando, setCobrando] = useState<Orden | null>(null);
  const resumen = useDatos<{ recibidasHoy: number; entregadasHoy: number; enProceso: number; listas: number; sinRecoger: number; paraHoy: number; atrasadas: number; abonadoHoy: string }>("/central/lavanderia/resumen");
  const [abonando, setAbonando] = useState<Orden | null>(null);
  const [aCaja, setACaja] = useState<Orden | null>(null);
  const actuar = async (ruta: string, cuerpo?: unknown, ok?: string) => {
    try { await api(ruta, { metodo: "POST", cuerpo: cuerpo ?? {} }); if (ok) aviso(ok); void ordenes.recargar(); void resumen.recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
  };
  if (cobrando) {
    const base: BaseDuplicada = {
      tipo: "E32", notas: `Lavandería #${cobrando.numero}`, cliente: cobrando.clienteDatos,
      lineas: cobrando.lineas.map((l) => ({ presentacionId: l.presentacionId, nombre: `${l.servicio} · ${cant(l)}`, cantidad: String(l.cantidad), descuento: "" })),
    };
    return <NuevaFactura duplicarDe={base} onCerrar={() => setCobrando(null)}
      onCreada={async (ventaId) => {
        try { await api(`/central/lavanderia/ordenes/${cobrando.id}/factura`, { metodo: "POST", cuerpo: { ventaId } }); aviso(`Ropa #${cobrando.numero} cobrada y entregada.`); }
        catch (e) { aviso(`La factura se emitió, pero la orden no se pudo cerrar: ${(e as Error).message}`, "error"); }
        setCobrando(null); void ordenes.recargar(); void resumen.recargar();
      }} />;
  }
  const lista = ordenes.datos ?? [];
  const dinero = (v: string | number) => `RD$ ${Number(v).toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const hoy = hoyRD();
  const COL = [["RECIBIDO", "Recibida"], ["EN_PROCESO", "En proceso"], ["LISTO", "Lista para entregar"]] as const;
  return (
    <>
      <div className="fila-acciones" style={{ marginBottom: 10 }}>
        <button className="boton primario" onClick={() => setNueva(true)}>Recibir ropa</button>
        <input style={{ maxWidth: 260 }} placeholder="Buscar por número, cliente o teléfono" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <button className="boton" onClick={() => void ordenes.recargar()}>Actualizar</button>
        {(() => { const x = lista.filter((o) => o.estado === "LISTO" && diasLista(o) >= 3).length; return x > 0 && <span className="texto-error pequeno">{x} {x === 1 ? "orden lista sin recoger" : "órdenes listas sin recoger"} hace 3 días o más</span>; })()}
      </div>
      <Aviso texto={ordenes.error} />
      {resumen.datos && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 8, marginBottom: 12 }}>
          {([["Recibidas hoy", resumen.datos.recibidasHoy, false], ["Entregadas hoy", resumen.datos.entregadasHoy, false], ["Para entregar hoy", resumen.datos.paraHoy, false],
            ["Atrasadas", resumen.datos.atrasadas, resumen.datos.atrasadas > 0], ["Listas sin recoger (3+ días)", resumen.datos.sinRecoger, resumen.datos.sinRecoger > 0],
            ["Abonado hoy", `RD$ ${Number(resumen.datos.abonadoHoy).toLocaleString("es-DO", { minimumFractionDigits: 2 })}`, false]] as const).map(([t, v, alerta]) => (
            <div key={t} className="tarjeta" style={{ margin: 0 }}><div className="suave pequeno">{t}</div><div className={alerta ? "texto-error" : ""} style={{ fontSize: "1.3em", fontWeight: 700 }}>{v}</div></div>
          ))}
        </div>
      )}
      {abonando && <Abonar orden={abonando} onCerrar={() => setAbonando(null)} onListo={(m) => { setAbonando(null); aviso(m); void ordenes.recargar(); void resumen.recargar(); }} />}
      {aCaja && <EnviarACaja orden={aCaja} onCerrar={() => setACaja(null)} onListo={(m) => { setACaja(null); aviso(m); void ordenes.recargar(); void resumen.recargar(); }} />}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 12, alignItems: "start" }}>
        {COL.map(([est, titulo]) => {
          const f = lista.filter((o) => o.estado === est);
          return (
            <div key={est} className="panel" style={{ minWidth: 0 }}>
              <h3 style={{ marginTop: 0 }}>{titulo} <span className="suave">({f.length})</span></h3>
              {!f.length && <p className="suave pequeno">Nada por aquí.</p>}
              {f.map((o) => {
                const tarde = o.estado !== "LISTO" && o.prometidaPara < hoy;
                return (
                  <div key={o.id} className="tarjeta" style={{ marginBottom: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <b style={{ fontSize: "1.15em" }}>#{o.numero} · {o.cliente}</b>
                      <span className={tarde ? "texto-error pequeno" : "suave pequeno"}>{tarde ? "Atrasada · " : "Entrega "}{fechaCorta(o.prometidaPara)}</span>
                    </div>
                    <ul style={{ margin: "6px 0 6px 18px", padding: 0 }}>{o.lineas.map((l) => <li key={l.servicioId}>{l.servicio} · {cant(l)}</li>)}</ul>
                    {o.prendas > 0 && <p className="pequeno" style={{ margin: "0 0 4px" }}>Piezas recibidas: <b>{o.prendas}</b></p>}
                    {o.notas && <p className="suave pequeno" style={{ margin: "0 0 6px" }}>{o.notas}</p>}
                    {o.estado === "LISTO" && diasLista(o) >= 3 && <p className="texto-error pequeno" style={{ margin: "0 0 6px" }}>Sin recoger hace {diasLista(o)} días</p>}
                    {o.totalEstimado && <p className="pequeno" style={{ margin: "0 0 4px" }}>Total estimado: <b>{dinero(o.totalEstimado)}</b>{Number(o.abonado) > 0 && <> · Resta: <b>{dinero(Math.max(0, Number(o.totalEstimado) - Number(o.abonado)))}</b></>}</p>}
                    {Number(o.abonado) > 0 && <p className="pequeno" style={{ margin: "0 0 6px" }}>Abonado: <b>{dinero(o.abonado)}</b>{o.enCaja ? " · ya está en caja para cobrarse" : ""}</p>}
                    <div className="fila-acciones" style={{ flexWrap: "wrap" }}>
                      {o.estado === "RECIBIDO" && <button className="boton primario" onClick={() => void actuar(`/central/lavanderia/ordenes/${o.id}/estado`, { estado: "EN_PROCESO" })}>Empezar</button>}
                      {o.estado !== "LISTO" && <button className={"boton" + (o.estado === "EN_PROCESO" ? " primario" : "")} onClick={() => void actuar(`/central/lavanderia/ordenes/${o.id}/estado`, { estado: "LISTO" })}>Marcar lista</button>}
                      {o.estado === "LISTO" && <>
                        {Number(o.abonado) > 0
                          ? <button className="boton primario" disabled={o.enCaja} onClick={() => setACaja(o)}>{o.enCaja ? "En caja" : "Enviar a caja (cobra lo que falta)"}</button>
                          : <button className="boton primario" onClick={() => setCobrando(o)}>Cobrar y entregar</button>}
                        {o.telefono && <a className="boton" style={{ textDecoration: "none", color: "inherit" }} target="_blank" rel="noreferrer"
                          href={whatsapp(o.telefono, `Hola ${o.cliente.split(" ")[0]}, su ropa (ticket #${o.numero}) ya está lista. ¡Lo esperamos!`)}>Avisar por WhatsApp</a>}
                      </>}
                      {!o.enCaja && <button className="boton" onClick={() => setAbonando(o)}>Abonar</button>}
                      <button className="boton" onClick={() => void imprimirEtiquetas(o).catch((e) => aviso((e as Error).message, "error"))}>Etiquetas</button>
                      <button className="boton" onClick={() => void imprimirTicket(o).catch((e) => aviso((e as Error).message, "error"))}>Imprimir ticket</button>
                      <button className="boton" onClick={() => confirm(`¿Cancelar la orden #${o.numero} de ${o.cliente}?`) && void actuar(`/central/lavanderia/ordenes/${o.id}/estado`, { estado: "CANCELADO" }, "Orden cancelada.")}>Cancelar</button>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      {nueva && <NuevaOrden onCerrar={() => setNueva(false)}
        onCreada={(o) => { setNueva(false); aviso(`Orden #${o.numero} creada. Entrega prometida: ${fechaCorta(o.prometidaPara)}.`); void ordenes.recargar(); void resumen.recargar(); }} />}
    </>
  );
}

function NuevaOrden({ onCerrar, onCreada }: { onCerrar: () => void; onCreada: (o: Orden) => void }) {
  const { sucursales } = useCatalogo();
  const servicios = useDatos<Servicio[]>("/central/lavanderia/servicios");
  const [cliente, setCliente] = useState("");
  const [telefono, setTelefono] = useState("");
  const [elegidos, setElegidos] = useState<Record<string, string>>({});
  const [prendas, setPrendas] = useState("");
  const [prometida, setPrometida] = useState("");
  const [notas, setNotas] = useState("");
  const [sucursalId, setSucursalId] = useState(sucursales[0]?.id ?? "");
  const [msg, setMsg] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [abono, setAbono] = useState("");
  const [formaAbono, setFormaAbono] = useState("EFECTIVO");
  const activos = (servicios.datos ?? []).filter((s) => s.activo);
  const totalVivo = activos.reduce((a, s) => a + (s.precio ? Number(s.precio) * num(elegidos[s.id] ?? "") : 0), 0);
  const crear = async () => {
    const sel = activos.filter((s) => num(elegidos[s.id] ?? "") > 0);
    if (cliente.trim().length < 2) return setMsg("Escriba el nombre del cliente.");
    if (!sel.length) return setMsg("Escriba cuántas prendas, libras o kilos lleva al menos un servicio.");
    setGuardando(true); setMsg("");
    try {
      const r = await api<{ id: string; numero: string; prometidaPara: string }>("/central/lavanderia/ordenes", { metodo: "POST", cuerpo: {
        clienteNombre: cliente.trim(), telefono: telefono.trim() || null, servicios: sel.map((s) => ({ servicioId: s.id, cantidad: num(elegidos[s.id]) })),
        prendas: Math.round(num(prendas)), ...(prometida ? { prometidaPara: prometida } : {}), notas: notas.trim() || null, ...(sucursalId ? { sucursalId } : {}),
      } });
      if (num(abono) > 0) {
        try { await api(`/central/lavanderia/ordenes/${r.id}/abonos`, { metodo: "POST", cuerpo: { monto: num(abono).toFixed(2), formaPago: formaAbono } }); }
        catch (e) { setMsg(`La orden #${r.numero} se creó, pero el abono no se pudo guardar: ${(e as Error).message}`); }
      }
      const lista = await api<Orden[]>(`/central/lavanderia/ordenes?estado=ACTIVAS&buscar=${r.numero}`);
      const o = lista.find((x) => x.id === r.id);
      if (o) void imprimirTicket(o).catch(() => {});
      onCreada(o ?? ({ numero: r.numero, prometidaPara: r.prometidaPara } as Orden));
    } catch (e) { setMsg((e as Error).message); }
    setGuardando(false);
  };
  return (
    <div className="fondo-modal" onMouseDown={onCerrar}>
      <div className="modal" style={{ maxWidth: 640 }} onMouseDown={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>Recibir ropa</h3>
        <Aviso texto={msg} />
        <div className="dos-col">
          <label className="campo"><span>Cliente</span><input autoFocus value={cliente} maxLength={80} onChange={(e) => setCliente(e.target.value)} /></label>
          <label className="campo"><span>Teléfono para avisarle (WhatsApp)</span><input inputMode="tel" value={telefono} maxLength={30} onChange={(e) => setTelefono(e.target.value)} /></label>
          {sucursales.length > 1 && <label className="campo"><span>Sucursal</span>
            <select value={sucursalId} onChange={(e) => setSucursalId(e.target.value)}>{sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>}
        </div>
        <h4 style={{ margin: "10px 0 4px" }}>Servicios</h4>
        {!activos.length && <p className="suave pequeno">Todavía no hay servicios: créelos en «Servicios y precios».</p>}
        {activos.map((s) => (
          <label key={s.id} className="en-linea" style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
            <input className="numero" style={{ width: 84, minWidth: 84, flexShrink: 0 }} inputMode="decimal" placeholder="0" value={elegidos[s.id] ?? ""} onChange={(e) => setElegidos({ ...elegidos, [s.id]: e.target.value.replace(/[^\d.]/g, "") })} />
            <span>{s.nombre} <span className="suave">· {s.precio ? `RD$ ${Number(s.precio).toFixed(2)} por ${UNIDAD[s.unidad][0]}` : UNIDAD[s.unidad][1]} · entrega en {s.diasEntrega} {s.diasEntrega === 1 ? "día" : "días"}</span></span>
          </label>
        ))}
        <div className="dos-col">
          <label className="campo"><span>Piezas recibidas (para contarlas al entregar)</span><input className="numero" inputMode="numeric" value={prendas} onChange={(e) => setPrendas(e.target.value.replace(/\D/g, ""))} /></label>
          <label className="campo"><span>Entrega prometida (si no, se calcula por el servicio)</span><input type="date" min={hoyRD()} value={prometida} onChange={(e) => setPrometida(e.target.value)} /></label>
        </div>
        {totalVivo > 0 && <p style={{ margin: "6px 0" }}>Total estimado: <b>RD$ {totalVivo.toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b> <span className="suave pequeno">(precio de lista; la factura final puede variar por ofertas)</span></p>}
        <div className="dos-col">
          <label className="campo"><span>Abono hoy (opcional)</span><input className="numero" inputMode="decimal" value={abono} onChange={(e) => setAbono(e.target.value.replace(/[^\d.]/g, ""))} /></label>
          {num(abono) > 0 && <label className="campo"><span>Forma del abono</span>
            <select value={formaAbono} onChange={(e) => setFormaAbono(e.target.value)}><option value="EFECTIVO">Efectivo</option><option value="TARJETA">Tarjeta</option><option value="TRANSFERENCIA">Transferencia</option></select></label>}
        </div>
        <label className="campo"><span>Notas (manchas, botones sueltos, prendas delicadas…)</span><input value={notas} maxLength={500} onChange={(e) => setNotas(e.target.value)} /></label>
        <div className="fila-acciones">
          <button className="boton primario" disabled={guardando} onClick={() => void crear()}>{guardando ? "Guardando…" : "Crear orden e imprimir ticket"}</button>
          <button className="boton" onClick={onCerrar}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}

function Servicios({ aviso }: { aviso: (t: string, tipo?: "ok" | "error") => void }) {
  const lista = useDatos<Servicio[]>("/central/lavanderia/servicios");
  const aux = useDatos<{ impuestos: { id: string; nombre: string; tasa: number }[] }>("/central/productos-auxiliares");
  const [nuevo, setNuevo] = useState(false);
  const [f, setF] = useState({ nombre: "", unidad: "PRENDA", precio: "", dias: "2" });
  const [guardando, setGuardando] = useState(false);
  const crear = async () => {
    if (f.nombre.trim().length < 2) return aviso("Escriba el nombre del servicio.", "error");
    if (num(f.precio) <= 0) return aviso("Escriba el precio.", "error");
    const itbis = aux.datos?.impuestos.find((i) => i.tasa === 0.18) ?? aux.datos?.impuestos[0];
    if (!itbis) return aviso("No hay ITBIS configurado.", "error");
    setGuardando(true);
    try {
      // Un producto de tipo servicio: así factura, ITBIS y comprobante funcionan como en cualquier venta
      const p = await api<{ id: string }>("/central/productos", { metodo: "POST", cuerpo: {
        sku: "LVD" + Date.now().toString(36).slice(-6).toUpperCase(), nombre: f.nombre.trim(), tipo: "SERVICIO", impuestoId: itbis.id, precioIncluyeItbis: true, categoriaId: null,
        presentaciones: [{ nombre: "Unidad", factor: "1", codigos: [], precios: { "1": num(f.precio).toFixed(2) }, porcentajes: {}, bases: {} }],
        sucursales: [], proveedores: [],
      } });
      const det = await api<{ presentaciones: { id: string }[] }>(`/central/productos/${p.id}`);
      await api("/central/lavanderia/servicios", { metodo: "POST", cuerpo: { nombre: f.nombre.trim(), unidad: f.unidad, presentacionId: det.presentaciones[0].id, diasEntrega: Math.round(num(f.dias)), activo: true } });
      window.dispatchEvent(new Event("factpos:catalogo"));
      setNuevo(false); setF({ nombre: "", unidad: "PRENDA", precio: "", dias: "2" }); aviso("Servicio creado."); void lista.recargar();
    } catch (e) { aviso((e as Error).message, "error"); }
    setGuardando(false);
  };
  const guardar = async (s: Servicio, cambios: Partial<Servicio>) => {
    const n = { ...s, ...cambios };
    try { await api(`/central/lavanderia/servicios/${s.id}`, { metodo: "PUT", cuerpo: { nombre: n.nombre, unidad: n.unidad, presentacionId: n.presentacionId, diasEntrega: n.diasEntrega, activo: n.activo } }); void lista.recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
  };
  return (
    <>
      <Aviso texto={lista.error} />
      <div className="fila-acciones" style={{ marginBottom: 10 }}><button className="boton primario" onClick={() => setNuevo(!nuevo)}>{nuevo ? "Cerrar" : "Nuevo servicio"}</button></div>
      {nuevo && (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Nuevo servicio</h3>
          <div className="dos-col">
            <label className="campo"><span>Nombre (Lavado por libra, Planchado, Lavado en seco, Edredón…)</span><input value={f.nombre} maxLength={80} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
            <label className="campo"><span>Se cobra por</span>
              <select value={f.unidad} onChange={(e) => setF({ ...f, unidad: e.target.value })}><option value="PRENDA">Prenda</option><option value="LIBRA">Libra</option><option value="KILO">Kilo</option></select></label>
            <label className="campo"><span>Precio por {UNIDAD[f.unidad][0]} (ITBIS incluido)</span><input className="numero" inputMode="decimal" value={f.precio} onChange={(e) => setF({ ...f, precio: e.target.value.replace(/[^\d.]/g, "") })} /></label>
            <label className="campo"><span>Días para entregarla</span><input className="numero" inputMode="numeric" value={f.dias} onChange={(e) => setF({ ...f, dias: e.target.value.replace(/\D/g, "") })} /></label>
          </div>
          <button className="boton primario" disabled={guardando} onClick={() => void crear()}>{guardando ? "Creando…" : "Crear servicio"}</button>
        </div>
      )}
      <div className="panel">
        {!(lista.datos ?? []).length && <p className="suave">Todavía no hay servicios. Cree el primero con «Nuevo servicio».</p>}
        {(lista.datos ?? []).map((s) => (
          <div key={s.id} className="tarjeta" style={{ marginBottom: 8, opacity: s.activo ? 1 : 0.6, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <span><b>{s.nombre}</b> <span className="suave">· {s.precio ? `RD$ ${Number(s.precio).toFixed(2)} ` : ""}por {UNIDAD[s.unidad][0]} · entrega en {s.diasEntrega} {s.diasEntrega === 1 ? "día" : "días"}</span></span>
            <button className="boton" onClick={() => void guardar(s, { activo: !s.activo })}>{s.activo ? "Desactivar" : "Activar"}</button>
          </div>
        ))}
      </div>
    </>
  );
}

/** Abono (pago adelantado): queda registrado en la orden y se descuenta al cobrar al entregar */
function Abonar({ orden, onCerrar, onListo }: { orden: Orden; onCerrar: () => void; onListo: (m: string) => void }) {
  const [monto, setMonto] = useState("");
  const [forma, setForma] = useState("EFECTIVO");
  const [ref, setRef] = useState("");
  const [err, setErr] = useState("");
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    setErr(""); setGuardando(true);
    try {
      const r = await api<{ numero: number }>(`/central/lavanderia/ordenes/${orden.id}/abonos`, { metodo: "POST", cuerpo: { monto: monto.trim(), formaPago: forma, ...(ref.trim() ? { referencia: ref.trim() } : {}) } });
      onListo(`Abono ${r.numero} de RD$ ${monto} guardado en la orden #${orden.numero}.`);
    } catch (e) { setErr((e as Error).message); } finally { setGuardando(false); }
  };
  return (
    <div className="panel" style={{ marginBottom: 12, maxWidth: 420 }}>
      <h3 style={{ marginTop: 0 }}>Abono a la orden #{orden.numero} · {orden.cliente}</h3>
      {Number(orden.abonado) > 0 && <p className="suave pequeno">Ya abonado: RD$ {Number(orden.abonado).toFixed(2)}</p>}
      <label className="campo"><span>Monto (RD$)</span><input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value.replace(",", "."))} autoFocus /></label>
      <label className="campo"><span>Forma de pago</span>
        <select value={forma} onChange={(e) => setForma(e.target.value)}>
          <option value="EFECTIVO">Efectivo</option><option value="TARJETA">Tarjeta</option><option value="TRANSFERENCIA">Transferencia</option><option value="OTRO">Otro</option>
        </select>
      </label>
      {forma !== "EFECTIVO" && <label className="campo"><span>Referencia</span><input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} /></label>}
      <Aviso texto={err} />
      <div className="fila-acciones">
        <button className="boton primario" disabled={guardando || !/^\d+(\.\d{1,2})?$/.test(monto.trim()) || !(Number(monto) > 0)} onClick={() => void guardar()}>{guardando ? "Guardando…" : "Guardar abono"}</button>
        <button className="boton" onClick={onCerrar}>Cancelar</button>
      </div>
    </div>
  );
}

/** Envía la orden lista (con sus abonos) a una caja: el cajero cobra solo lo que falta y la orden queda entregada */
function EnviarACaja({ orden, onCerrar, onListo }: { orden: Orden; onCerrar: () => void; onListo: (m: string) => void }) {
  const cajas = useDatos<{ cajaId: string; caja: string; tipo?: string; sucursalId: string; sucursal: string }[]>("/central/facturas/cajas-abiertas");
  const lista = (cajas.datos ?? []).filter((c) => c.tipo !== "FACTURACION" && c.sucursalId === orden.sucursalId);
  const [cajaId, setCajaId] = useState("");
  const [err, setErr] = useState("");
  const [guardando, setGuardando] = useState(false);
  const elegida = cajaId || lista[0]?.cajaId || "";
  const enviar = async () => {
    setErr(""); setGuardando(true);
    try {
      await api("/central/por-cobrar", { metodo: "POST", cuerpo: { cajaId: elegida, items: orden.lineas.map((l) => ({ presentacionId: l.presentacionId, cantidad: String(l.cantidad) })), lavanderiaOrdenId: orden.id, origen: "LAVANDERIA", referencia: `Lavandería #${orden.numero}` } });
      onListo(`Orden #${orden.numero} enviada a caja: el cajero cobra lo que falta (ya abonó RD$ ${Number(orden.abonado).toFixed(2)}).`);
    } catch (e) { setErr((e as Error).message); } finally { setGuardando(false); }
  };
  return (
    <div className="panel" style={{ marginBottom: 12, maxWidth: 420 }}>
      <h3 style={{ marginTop: 0 }}>Enviar a caja · orden #{orden.numero}</h3>
      <p className="suave pequeno">Ya abonó RD$ {Number(orden.abonado).toFixed(2)}. La caja cobra solo el resto.</p>
      {!lista.length && !cajas.cargando && <p className="texto-error pequeno">No hay una caja abierta en esta sucursal.</p>}
      {!!lista.length && <label className="campo"><span>Caja</span>
        <select value={elegida} onChange={(e) => setCajaId(e.target.value)}>{lista.map((c) => <option key={c.cajaId} value={c.cajaId}>{c.caja}</option>)}</select>
      </label>}
      <Aviso texto={err} />
      <div className="fila-acciones">
        <button className="boton primario" disabled={guardando || !elegida} onClick={() => void enviar()}>{guardando ? "Enviando…" : "Enviar a caja"}</button>
        <button className="boton" onClick={onCerrar}>Cancelar</button>
      </div>
    </div>
  );
}
