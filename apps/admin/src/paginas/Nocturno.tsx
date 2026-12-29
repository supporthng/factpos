import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { esCode128B, svgCode128 } from "@factpos/compartido";
import { api } from "../api";
import { imprimirHtml } from "../impresion";
import { Aviso, Encabezado, useCatalogo, useDatos } from "../ui";

/**
 * Discoteca y bar nocturno (módulo NOCTURNO). La noche se abre y se cierra a mano (cruza la medianoche) y lleva el aforo;
 * la puerta cuenta entradas y salidas y, si la entrada cobra, manda la venta a una caja. Aparte: botellas guardadas para otra noche
 * y reservas de mesa con depósito. Las mesas y cuentas son las del módulo de mesas.
 */
type Aviso_ = (t: string, tipo?: "ok" | "error") => void;
interface Tipo { id: string; nombre: string; presentacionId: string | null; activo: boolean; precio: string | null }
interface Noche {
  id: string; nombre: string; aforo: number; estado: "ABIERTO" | "CERRADO"; abiertoEn: string; cerradoEn: string | null; sucursalId: string;
  entraron: number; salieron: number; porTipo: { tipoEntradaId: string | null; nombre: string; cantidad: number; cobra: boolean }[];
}
interface Botella { id: string; numero: string; cliente: string; telefono: string | null; botella: string; nivel: string; mesa: string | null; venceEl: string; estado: string; notas: string | null; vencida: boolean }
interface Reserva { id: string; numero: string; fecha: string; hora: string | null; mesa: string | null; nombre: string; telefono: string | null; personas: number; deposito: string; formaDeposito: string | null; consumoMinimo: string | null; botella: string | null; valeCodigo: string | null; valeSaldo: string | null; promotor: string | null; estado: string; notas: string | null }

const num = (v: string) => Number(v.replace(/[^\d.]/g, "")) || 0;
const fechaCorta = (iso: string) => { const [a, m, d] = iso.split("-"); return `${d}/${m}/${a}`; };
const hoyRD = () => new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
const dinero = (v: string | number) => `RD$ ${Number(v).toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-DO", { hour: "2-digit", minute: "2-digit", timeZone: "America/Santo_Domingo" });
const whatsapp = (tel: string, texto: string) => {
  const d = tel.replace(/\D/g, "");
  return `https://wa.me/${d.length === 10 ? `1${d}` : d}?text=${encodeURIComponent(texto)}`;
};

/** FactPOS Lite: lo básico de la discoteca. La puerta, las entradas, los promotores, la comisión de meseros, los tragos en ml y el resumen de la noche son de la versión completa. */
const PESTANAS_LITE: readonly string[] = ["pulseras", "botellas", "reservas"];

export function Nocturno() {
  type Pestana = "puerta" | "pulseras" | "botellas" | "reservas" | "promotores" | "comisiones" | "entradas" | "qr" | "ml" | "resumen";
  // FactPOS Lite: solo lo básico de la discoteca (pulseras, botellas guardadas y reservas). Mientras se consulta, se muestra lo básico.
  const [lite, setLite] = useState<boolean | null>(null);
  useEffect(() => { api<{ soloConsulta?: boolean }>("/central/movil").then((r) => setLite(!!r.soloConsulta)).catch(() => setLite(false)); }, []);
  const [pestana, setPestana] = useState<Pestana>("puerta");
  useEffect(() => { if (lite !== false && !PESTANAS_LITE.includes(pestana)) setPestana("pulseras"); }, [lite, pestana]);
  const [msg, setMsg] = useState<{ t: string; tipo: "ok" | "error" } | null>(null);
  const aviso: Aviso_ = (t, tipo = "ok") => setMsg({ t, tipo });
  return (
    <>
      <Encabezado titulo="Discoteca" descripcion={lite === false ? "Abra la noche, cuente la puerta con su aforo, guarde las botellas que sobran y reciba reservas de mesa con depósito." : "Pulseras de consumo, botellas guardadas y reservas de mesa con depósito."} />
      {msg && <Aviso texto={msg.t} tipo={msg.tipo} />}
      <div className="fila-acciones" style={{ marginBottom: 10 }}>
        {([["puerta", "Puerta"], ["resumen", "Resumen"], ["pulseras", "Pulseras"], ["botellas", "Botellas guardadas"], ["ml", "Tragos (ml)"], ["reservas", "Reservas"], ["qr", "Entradas QR"], ["promotores", "Promotores"], ["comisiones", "Meseros"], ["entradas", "Tipos de entrada"]] as const)
          .filter(([id]) => lite === false || PESTANAS_LITE.includes(id)).map(([id, t]) =>
          <button key={id} className={"boton" + (pestana === id ? " primario" : "")} onClick={() => { setPestana(id); setMsg(null); }}>{t}</button>)}
      </div>
      {pestana === "puerta" && <Puerta aviso={aviso} />}
      {pestana === "resumen" && <ResumenNoche />}
      {pestana === "pulseras" && <Pulseras aviso={aviso} />}
      {pestana === "qr" && <EntradasQR aviso={aviso} />}
      {pestana === "promotores" && <Promotores aviso={aviso} />}
      {pestana === "botellas" && <Botellas aviso={aviso} />}
      {pestana === "ml" && <TragosMl aviso={aviso} />}
      {pestana === "reservas" && <Reservas aviso={aviso} />}
      {pestana === "comisiones" && <Comisiones aviso={aviso} />}
      {pestana === "entradas" && <Entradas aviso={aviso} />}
    </>
  );
}

// ------------------------------------------------------------------------------------------------------------------ Puerta
function Puerta({ aviso }: { aviso: Aviso_ }) {
  const { sucursales } = useCatalogo();
  const [sucursalId, setSucursalId] = useState(sucursales[0]?.id ?? "");
  const q = sucursalId ? `?sucursalId=${sucursalId}` : "";
  const noche = useDatos<Noche | null>(`/central/nocturno/noche${q}`);
  const tipos = useDatos<Tipo[]>("/central/nocturno/tipos-entrada");
  const cajas = useDatos<{ cajaId: string; caja: string; tipo?: string; sucursalId: string }[]>("/central/facturas/cajas-abiertas");
  const [nombre, setNombre] = useState("");
  const [aforo, setAforo] = useState("");
  const [cajaId, setCajaId] = useState("");
  const [cantidad, setCantidad] = useState("1");
  const [ocupado, setOcupado] = useState(false);
  const n = noche.datos;
  const cajasSuc = (cajas.datos ?? []).filter((c) => c.tipo !== "FACTURACION" && (!sucursalId || c.sucursalId === sucursalId));
  const caja = cajaId || cajasSuc[0]?.cajaId || "";
  const cant = Math.max(1, Math.round(num(cantidad)) || 1);
  const dentro = n ? n.entraron - n.salieron : 0;
  const recargar = () => { void noche.recargar(); };

  const abrir = async () => {
    try { await api("/central/nocturno/noche", { metodo: "POST", cuerpo: { nombre: nombre.trim(), aforo: Math.round(num(aforo)), ...(sucursalId ? { sucursalId } : {}) } }); setNombre(""); aviso("Noche abierta."); recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
  };
  const cerrar = async () => {
    if (!n || !confirm(`¿Cerrar la noche «${n.nombre}»? Entraron ${n.entraron} personas.`)) return;
    try { await api(`/central/nocturno/noche/${n.id}/cerrar`, { metodo: "POST", cuerpo: {} }); aviso("Noche cerrada."); recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
  };
  /** Una entrada: si cobra, primero se manda a la caja; después se anota en la puerta */
  const entra = async (t: Tipo) => {
    if (!n || ocupado) return;
    setOcupado(true);
    try {
      let porCobrarId: string | undefined;
      if (t.presentacionId) {
        if (!caja) throw new Error("Abra una caja para cobrar las entradas.");
        const r = await api<{ id: string }>("/central/por-cobrar", { metodo: "POST", cuerpo: { cajaId: caja, items: [{ presentacionId: t.presentacionId, cantidad: String(cant) }], origen: "NOCTURNO", referencia: `Entrada ${t.nombre}` } });
        porCobrarId = r.id;
      }
      const cuerpo = { tipoEntradaId: t.id, cantidad: cant, porCobrarId };
      try { await api(`/central/nocturno/noche/${n.id}/ingresos`, { metodo: "POST", cuerpo }); }
      catch (e) {
        const m = (e as Error).message;
        if (!m.startsWith("AFORO:") || !confirm(`${m.replace("AFORO: ", "")}\n\n¿Dejar entrar de todos modos?`)) throw e;
        await api(`/central/nocturno/noche/${n.id}/ingresos`, { metodo: "POST", cuerpo: { ...cuerpo, forzar: true } });
      }
      aviso(`${cant} ${t.nombre}${t.presentacionId ? " · enviada a caja para cobrar" : ""}.`); setCantidad("1"); recargar();
    } catch (e) { aviso((e as Error).message.replace(/^AFORO: /, ""), "error"); }
    setOcupado(false);
  };
  const sale = async () => {
    if (!n || ocupado) return;
    setOcupado(true);
    try { await api(`/central/nocturno/noche/${n.id}/ingresos`, { metodo: "POST", cuerpo: { sentido: "SALE", cantidad: cant } }); setCantidad("1"); recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
    setOcupado(false);
  };

  const pct = n && n.aforo > 0 ? Math.min(100, Math.round((dentro / n.aforo) * 100)) : 0;
  return (
    <>
      {sucursales.length > 1 && (
        <label className="campo" style={{ maxWidth: 260 }}><span>Sucursal</span>
          <select value={sucursalId} onChange={(e) => setSucursalId(e.target.value)}>{sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
      )}
      <Aviso texto={noche.error} />
      {!n && !noche.cargando && (
        <div className="panel" style={{ maxWidth: 520 }}>
          <h3 style={{ marginTop: 0 }}>No hay una noche abierta</h3>
          <p className="suave pequeno">Abra la noche al empezar y ciérrela cuando termine, aunque pase de la medianoche.</p>
          <div className="dos-col">
            <label className="campo"><span>Nombre de la noche</span><input value={nombre} maxLength={80} placeholder="Sábado de reggaetón" onChange={(e) => setNombre(e.target.value)} /></label>
            <label className="campo"><span>Aforo (0 = sin límite)</span><input className="numero" inputMode="numeric" value={aforo} onChange={(e) => setAforo(e.target.value.replace(/\D/g, ""))} /></label>
          </div>
          <button className="boton primario" disabled={nombre.trim().length < 2} onClick={() => void abrir()}>Abrir la noche</button>
        </div>
      )}
      {n && (
        <>
          <div className="panel" style={{ marginBottom: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
              <h3 style={{ margin: 0 }}>{n.nombre} <span className="suave pequeno">· abierta a las {hora(n.abiertoEn)}</span></h3>
              <button className="boton" onClick={() => void cerrar()}>Cerrar la noche</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 8, margin: "10px 0" }}>
              <div className="tarjeta" style={{ margin: 0 }}><div className="suave pequeno">Adentro ahora</div><div style={{ fontSize: "1.8em", fontWeight: 700 }}>{dentro}{n.aforo > 0 && <span className="suave" style={{ fontSize: ".5em" }}> / {n.aforo}</span>}</div></div>
              <div className="tarjeta" style={{ margin: 0 }}><div className="suave pequeno">Entraron en total</div><div style={{ fontSize: "1.8em", fontWeight: 700 }}>{n.entraron}</div></div>
              <div className="tarjeta" style={{ margin: 0 }}><div className="suave pequeno">Salieron</div><div style={{ fontSize: "1.8em", fontWeight: 700 }}>{n.salieron}</div></div>
            </div>
            {n.aforo > 0 && (
              <div title={`${pct}% del aforo`} style={{ background: "var(--borde, #e3e6ea)", borderRadius: 6, height: 10, overflow: "hidden" }}>
                <div style={{ width: `${pct}%`, height: "100%", background: pct >= 100 ? "#c0392b" : pct >= 85 ? "#e08e0b" : "#1f8a70" }} />
              </div>
            )}
            {n.aforo > 0 && pct >= 100 && <p className="texto-error pequeno" style={{ margin: "6px 0 0" }}>Aforo completo: para dejar entrar a alguien más hay que confirmarlo.</p>}
          </div>
          <div className="panel" style={{ marginBottom: 12 }}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end", marginBottom: 8 }}>
              <label className="campo" style={{ margin: 0 }}><span>Cuántos</span>
                <input className="numero" style={{ width: 80 }} inputMode="numeric" value={cantidad} onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ""))} /></label>
              {cajasSuc.length > 0 && <label className="campo" style={{ margin: 0 }}><span>Cobrar en</span>
                <select value={caja} onChange={(e) => setCajaId(e.target.value)}>{cajasSuc.map((c) => <option key={c.cajaId} value={c.cajaId}>{c.caja}</option>)}</select></label>}
              <button className="boton" disabled={ocupado || dentro <= 0} onClick={() => void sale()}>Salen {cant}</button>
            </div>
            {!(tipos.datos ?? []).some((t) => t.activo) && <p className="suave pequeno">Todavía no hay tipos de entrada: créelos en «Tipos de entrada».</p>}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: 8 }}>
              {(tipos.datos ?? []).filter((t) => t.activo).map((t) => (
                <button key={t.id} className="boton primario" style={{ padding: "14px 8px", display: "block" }} disabled={ocupado} onClick={() => void entra(t)}>
                  <div style={{ fontWeight: 700 }}>{t.nombre}</div>
                  <div style={{ fontSize: ".85em", opacity: 0.9 }}>{t.presentacionId ? (t.precio ? dinero(t.precio) : "Cobra") : "Sin cobro"}</div>
                </button>
              ))}
            </div>
          </div>
          {n.porTipo.length > 0 && (
            <div className="panel">
              <h4 style={{ marginTop: 0 }}>Entradas de la noche</h4>
              {n.porTipo.map((x) => <div key={x.nombre} style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--borde, #eee)", padding: "4px 0" }}><span>{x.nombre}{!x.cobra && <span className="suave pequeno"> · sin cobro</span>}</span><b>{x.cantidad}</b></div>)}
            </div>
          )}
        </>
      )}
      <Historial sucursalId={sucursalId} />
    </>
  );
}

function Historial({ sucursalId }: { sucursalId: string }) {
  const h = useDatos<Noche[]>(`/central/nocturno/noches${sucursalId ? `?sucursalId=${sucursalId}` : ""}`);
  const cerradas = (h.datos ?? []).filter((x) => x.estado === "CERRADO");
  if (!cerradas.length) return null;
  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <h4 style={{ marginTop: 0 }}>Noches anteriores</h4>
      {cerradas.map((x) => (
        <div key={x.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", borderBottom: "1px solid var(--borde, #eee)", padding: "4px 0" }}>
          <span><b>{x.nombre}</b> <span className="suave pequeno">· {fechaCorta(x.abiertoEn.slice(0, 10))}</span></span>
          <span>{x.entraron} entraron{x.aforo > 0 ? ` · aforo ${x.aforo}` : ""}</span>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------------------------ Botellas guardadas
function Botellas({ aviso }: { aviso: Aviso_ }) {
  const [buscar, setBuscar] = useState("");
  const lista = useDatos<Botella[]>(`/central/nocturno/botellas?estado=GUARDADA${buscar.trim() ? `&buscar=${encodeURIComponent(buscar.trim())}` : ""}`);
  const [nueva, setNueva] = useState(false);
  const [f, setF] = useState({ cliente: "", telefono: "", botella: "", nivel: "1/2", mesa: "", dias: "30" });
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    setGuardando(true);
    try {
      const r = await api<{ numero: string; venceEl: string }>("/central/nocturno/botellas", { metodo: "POST", cuerpo: {
        clienteNombre: f.cliente.trim(), telefono: f.telefono.trim() || null, botella: f.botella.trim(), nivel: f.nivel, mesa: f.mesa.trim() || null, dias: Math.max(1, Math.round(num(f.dias))) } });
      aviso(`Botella #${r.numero} guardada hasta el ${fechaCorta(r.venceEl)}.`); setNueva(false); setF({ cliente: "", telefono: "", botella: "", nivel: "1/2", mesa: "", dias: "30" }); void lista.recargar();
    } catch (e) { aviso((e as Error).message, "error"); }
    setGuardando(false);
  };
  const cerrar = async (b: Botella, estado: "RETIRADA" | "DESCARTADA") => {
    try { await api(`/central/nocturno/botellas/${b.id}/cerrar`, { metodo: "POST", cuerpo: { estado } }); aviso(estado === "RETIRADA" ? "Botella entregada al cliente." : "Botella descartada."); void lista.recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
  };
  return (
    <>
      <div className="fila-acciones" style={{ marginBottom: 10 }}>
        <button className="boton primario" onClick={() => setNueva(!nueva)}>Guardar una botella</button>
        <input style={{ maxWidth: 260 }} placeholder="Buscar por cliente, botella o número" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
      </div>
      <Aviso texto={lista.error} />
      {nueva && (
        <div className="panel" style={{ marginBottom: 12, maxWidth: 640 }}>
          <div className="dos-col">
            <label className="campo"><span>Cliente</span><input value={f.cliente} maxLength={80} onChange={(e) => setF({ ...f, cliente: e.target.value })} /></label>
            <label className="campo"><span>Teléfono</span><input inputMode="tel" value={f.telefono} maxLength={30} onChange={(e) => setF({ ...f, telefono: e.target.value })} /></label>
            <label className="campo"><span>Botella</span><input value={f.botella} maxLength={80} placeholder="Johnnie Walker Black" onChange={(e) => setF({ ...f, botella: e.target.value })} /></label>
            <label className="campo"><span>Cuánto queda</span>
              <select value={f.nivel} onChange={(e) => setF({ ...f, nivel: e.target.value })}><option value="1/4">Un cuarto</option><option value="1/2">La mitad</option><option value="3/4">Tres cuartos</option></select></label>
            <label className="campo"><span>Mesa</span><input value={f.mesa} maxLength={30} onChange={(e) => setF({ ...f, mesa: e.target.value })} /></label>
            <label className="campo"><span>Guardarla por (días)</span><input className="numero" inputMode="numeric" value={f.dias} onChange={(e) => setF({ ...f, dias: e.target.value.replace(/\D/g, "") })} /></label>
          </div>
          <div className="fila-acciones">
            <button className="boton primario" disabled={guardando || f.cliente.trim().length < 2 || f.botella.trim().length < 2} onClick={() => void guardar()}>{guardando ? "Guardando…" : "Guardar botella"}</button>
            <button className="boton" onClick={() => setNueva(false)}>Cancelar</button>
          </div>
        </div>
      )}
      {!(lista.datos ?? []).length && !lista.cargando && <p className="suave">No hay botellas guardadas.</p>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: 10 }}>
        {(lista.datos ?? []).map((b) => (
          <div key={b.id} className="tarjeta" style={{ margin: 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b>#{b.numero} · {b.cliente}</b><span className={b.vencida ? "texto-error pequeno" : "suave pequeno"}>{b.vencida ? "Vencida · " : "Vence "}{fechaCorta(b.venceEl)}</span></div>
            <div>{b.botella} · <b>queda {b.nivel === "1/4" ? "un cuarto" : b.nivel === "1/2" ? "la mitad" : "tres cuartos"}</b>{b.mesa ? ` · mesa ${b.mesa}` : ""}</div>
            <div className="fila-acciones" style={{ flexWrap: "wrap", marginTop: 6 }}>
              <button className="boton primario" onClick={() => void cerrar(b, "RETIRADA")}>Entregar al cliente</button>
              {b.telefono && <a className="boton" style={{ textDecoration: "none", color: "inherit" }} target="_blank" rel="noreferrer"
                href={whatsapp(b.telefono, `Hola ${b.cliente.split(" ")[0]}, le recordamos que tiene guardada su botella ${b.botella} hasta el ${fechaCorta(b.venceEl)}. ¡Lo esperamos!`)}>Avisar por WhatsApp</a>}
              <button className="boton" onClick={() => confirm(`¿Descartar la botella #${b.numero}?`) && void cerrar(b, "DESCARTADA")}>Descartar</button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// ------------------------------------------------------------------------------------------------------------------ Reservas
function Reservas({ aviso }: { aviso: Aviso_ }) {
  const [buscar, setBuscar] = useState("");
  const lista = useDatos<Reserva[]>(`/central/nocturno/reservas${buscar.trim() ? `?buscar=${encodeURIComponent(buscar.trim())}` : ""}`);
  const [nueva, setNueva] = useState(false);
  const vacio = { fecha: hoyRD(), hora: "", mesa: "", nombre: "", telefono: "", personas: "4", deposito: "", forma: "EFECTIVO", minimo: "", botella: "", notas: "", promotorId: "", cajaId: "", mesaId: "" };
  const mesasPlano = useDatos<{ id: string; nombre: string; zona: string; capacidad: number; forma: string; reservadaPara: string | null }[]>("/central/nocturno/mesas");
  const promotores = useDatos<{ id: string; nombre: string; activo: boolean }[]>("/central/nocturno/promotores");
  const cajas = useDatos<{ cajaId: string; caja: string; tipo?: string }[]>("/central/facturas/cajas-abiertas");
  const cajasOk = (cajas.datos ?? []).filter((c) => c.tipo !== "FACTURACION");
  const [f, setF] = useState(vacio);
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    setGuardando(true);
    try {
      const dep = num(f.deposito);
      const r = await api<{ numero: string; valeCodigo: string | null }>("/central/nocturno/reservas", { metodo: "POST", cuerpo: {
        fecha: f.fecha, hora: f.hora || null, mesa: f.mesaId ? null : f.mesa.trim() || null, ...(f.mesaId ? { mesaId: f.mesaId } : {}), nombre: f.nombre.trim(), telefono: f.telefono.trim() || null, personas: Math.max(1, Math.round(num(f.personas))),
        deposito: dep.toFixed(2), ...(dep > 0 ? { formaDeposito: f.forma } : {}), ...(num(f.minimo) > 0 ? { consumoMinimo: num(f.minimo).toFixed(2) } : {}), botella: f.botella.trim() || null, notas: f.notas.trim() || null,
        ...(f.promotorId ? { promotorId: f.promotorId } : {}), ...(dep > 0 && f.forma === "EFECTIVO" && (f.cajaId || cajasOk[0]) ? { cajaId: f.cajaId || cajasOk[0].cajaId } : {}) } });
      aviso(`Reserva #${r.numero} guardada.${r.valeCodigo ? ` Código del depósito: ${r.valeCodigo}` : ""}`); setNueva(false); setF(vacio); void lista.recargar();
    } catch (e) { aviso((e as Error).message, "error"); }
    setGuardando(false);
  };
  const estado = async (r: Reserva, e: "LLEGO" | "NO_LLEGO" | "CANCELADA") => {
    try { await api(`/central/nocturno/reservas/${r.id}/estado`, { metodo: "POST", cuerpo: { estado: e } }); void lista.recargar(); }
    catch (er) { aviso((er as Error).message, "error"); }
  };
  const ETQ: Record<string, string> = { PENDIENTE: "Pendiente", LLEGO: "Llegó", NO_LLEGO: "No llegó", CANCELADA: "Cancelada" };
  return (
    <>
      <div className="fila-acciones" style={{ marginBottom: 10 }}>
        <button className="boton primario" onClick={() => setNueva(!nueva)}>Nueva reserva</button>
        <input style={{ maxWidth: 260 }} placeholder="Buscar por nombre, teléfono o mesa" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
      </div>
      <Aviso texto={lista.error} />
      {nueva && (
        <div className="panel" style={{ marginBottom: 12, maxWidth: 700 }}>
          <div className="dos-col">
            <label className="campo"><span>Nombre</span><input value={f.nombre} maxLength={80} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
            <label className="campo"><span>Teléfono</span><input inputMode="tel" value={f.telefono} maxLength={30} onChange={(e) => setF({ ...f, telefono: e.target.value })} /></label>
            <label className="campo"><span>Fecha</span><input type="date" min={hoyRD()} value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
            <label className="campo"><span>Hora (opcional)</span><input type="time" value={f.hora} onChange={(e) => setF({ ...f, hora: e.target.value })} /></label>
            {(mesasPlano.datos ?? []).length > 0 && <label className="campo"><span>Mesa del plano del salón</span>
              <select value={f.mesaId} onChange={(e) => setF({ ...f, mesaId: e.target.value })}><option value="">Otra (escribirla)</option>
                {(mesasPlano.datos ?? []).map((m) => <option key={m.id} value={m.id}>{m.nombre} · {m.zona} · {m.capacidad} pers.{m.forma === "MUEBLE" ? " · mueble" : ""}{m.reservadaPara ? ` (hoy: ${m.reservadaPara})` : ""}</option>)}</select></label>}
            {!f.mesaId && <label className="campo"><span>Mesa o zona</span><input value={f.mesa} maxLength={30} placeholder="VIP 3" onChange={(e) => setF({ ...f, mesa: e.target.value })} /></label>}
            <label className="campo"><span>Personas</span><input className="numero" inputMode="numeric" value={f.personas} onChange={(e) => setF({ ...f, personas: e.target.value.replace(/\D/g, "") })} /></label>
            <label className="campo"><span>Depósito (RD$)</span><input className="numero" inputMode="decimal" value={f.deposito} onChange={(e) => setF({ ...f, deposito: e.target.value.replace(/[^\d.]/g, "") })} /></label>
            {num(f.deposito) > 0 && <label className="campo"><span>Cómo pagó el depósito</span>
              <select value={f.forma} onChange={(e) => setF({ ...f, forma: e.target.value })}><option value="EFECTIVO">Efectivo</option><option value="TARJETA">Tarjeta</option><option value="TRANSFERENCIA">Transferencia</option><option value="OTRO">Otro</option></select></label>}
            {num(f.deposito) > 0 && f.forma === "EFECTIVO" && cajasOk.length > 0 && <label className="campo"><span>Entra a la gaveta de</span>
              <select value={f.cajaId || cajasOk[0].cajaId} onChange={(e) => setF({ ...f, cajaId: e.target.value })}>{cajasOk.map((c) => <option key={c.cajaId} value={c.cajaId}>{c.caja}</option>)}</select></label>}
            {(promotores.datos ?? []).some((p) => p.activo) && <label className="campo"><span>Promotor (opcional)</span>
              <select value={f.promotorId} onChange={(e) => setF({ ...f, promotorId: e.target.value })}><option value="">Sin promotor</option>{(promotores.datos ?? []).filter((p) => p.activo).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>}
            <label className="campo"><span>Consumo mínimo (RD$)</span><input className="numero" inputMode="decimal" value={f.minimo} onChange={(e) => setF({ ...f, minimo: e.target.value.replace(/[^\d.]/g, "") })} /></label>
            <label className="campo"><span>Botella o paquete pedido</span><input value={f.botella} maxLength={120} onChange={(e) => setF({ ...f, botella: e.target.value })} /></label>
          </div>
          <label className="campo"><span>Notas (cumpleaños, torta, quién la recibe…)</span><input value={f.notas} maxLength={300} onChange={(e) => setF({ ...f, notas: e.target.value })} /></label>
          <p className="suave pequeno" style={{ margin: "0 0 8px" }}>Con depósito, la reserva genera un código de vale (VAL-…): se lo da al cliente, y al cobrar la mesa el cajero lo escribe como forma de pago. Vale hasta 7 días después de la fecha.</p>
          <div className="fila-acciones">
            <button className="boton primario" disabled={guardando || f.nombre.trim().length < 2} onClick={() => void guardar()}>{guardando ? "Guardando…" : "Guardar reserva"}</button>
            <button className="boton" onClick={() => setNueva(false)}>Cancelar</button>
          </div>
        </div>
      )}
      {!(lista.datos ?? []).length && !lista.cargando && <p className="suave">No hay reservas desde hoy en adelante.</p>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(320px,1fr))", gap: 10 }}>
        {(lista.datos ?? []).map((r) => (
          <div key={r.id} className="tarjeta" style={{ margin: 0, opacity: r.estado === "PENDIENTE" || r.estado === "LLEGO" ? 1 : 0.6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b>#{r.numero} · {r.nombre}</b><span className="suave pequeno">{fechaCorta(r.fecha)}{r.hora ? ` · ${r.hora}` : ""}</span></div>
            <div>{r.mesa ? `Mesa ${r.mesa} · ` : ""}{r.personas} {r.personas === 1 ? "persona" : "personas"} · <b>{ETQ[r.estado]}</b></div>
            {r.botella && <div className="pequeno">Botella: {r.botella}</div>}
            {r.promotor && <div className="pequeno">Promotor: {r.promotor}</div>}
            {Number(r.deposito) > 0 && <div className="pequeno">Depósito: <b>{dinero(r.deposito)}</b> ({r.formaDeposito?.toLowerCase()})</div>}
            {r.valeCodigo && <div className="pequeno">Código del depósito: <b style={{ letterSpacing: 1 }}>{r.valeCodigo}</b> · {Number(r.valeSaldo ?? 0) < Number(r.deposito) ? <span>ya usado, queda {dinero(r.valeSaldo ?? 0)}</span> : "sin usar"}</div>}
            {r.consumoMinimo && <div className="pequeno">Consumo mínimo: <b>{dinero(r.consumoMinimo)}</b></div>}
            {r.notas && <div className="suave pequeno">{r.notas}</div>}
            {r.estado === "PENDIENTE" && (
              <div className="fila-acciones" style={{ flexWrap: "wrap", marginTop: 6 }}>
                <button className="boton primario" onClick={() => void estado(r, "LLEGO")}>Llegó</button>
                <button className="boton" onClick={() => void estado(r, "NO_LLEGO")}>No llegó</button>
                {r.telefono && <a className="boton" style={{ textDecoration: "none", color: "inherit" }} target="_blank" rel="noreferrer"
                  href={whatsapp(r.telefono, `Hola ${r.nombre.split(" ")[0]}, confirmamos su reserva${r.mesa ? ` de la mesa ${r.mesa}` : ""} para el ${fechaCorta(r.fecha)}${r.hora ? ` a las ${r.hora}` : ""}. ¡Lo esperamos!`)}>Confirmar por WhatsApp</a>}
                <button className="boton" onClick={() => confirm(`¿Cancelar la reserva #${r.numero}?${Number(r.deposito) > 0 ? " El vale del depósito sigue valiendo hasta su fecha; si hay que devolver el dinero, resuélvalo con el administrador." : ""}`) && void estado(r, "CANCELADA")}>Cancelar</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

// ------------------------------------------------------------------------------------------------------------------ Tipos de entrada
function Entradas({ aviso }: { aviso: Aviso_ }) {
  const lista = useDatos<Tipo[]>("/central/nocturno/tipos-entrada");
  const aux = useDatos<{ impuestos: { id: string; nombre: string; tasa: number }[] }>("/central/productos-auxiliares");
  const [nuevo, setNuevo] = useState(false);
  const [f, setF] = useState({ nombre: "", precio: "" });
  const [guardando, setGuardando] = useState(false);
  const crear = async () => {
    if (f.nombre.trim().length < 2) return aviso("Escriba el nombre de la entrada.", "error");
    setGuardando(true);
    try {
      let presentacionId: string | null = null;
      if (num(f.precio) > 0) {
        const itbis = aux.datos?.impuestos.find((i) => i.tasa === 0.18) ?? aux.datos?.impuestos[0];
        if (!itbis) throw new Error("No hay ITBIS configurado.");
        // Un producto de tipo servicio: así factura, ITBIS y comprobante funcionan como en cualquier venta
        const p = await api<{ id: string }>("/central/productos", { metodo: "POST", cuerpo: {
          sku: "ENT" + Date.now().toString(36).slice(-6).toUpperCase(), nombre: `Entrada ${f.nombre.trim()}`, tipo: "SERVICIO", impuestoId: itbis.id, precioIncluyeItbis: true, categoriaId: null,
          presentaciones: [{ nombre: "Unidad", factor: "1", codigos: [], precios: { "1": num(f.precio).toFixed(2) }, porcentajes: {}, bases: {} }], sucursales: [], proveedores: [],
        } });
        presentacionId = (await api<{ presentaciones: { id: string }[] }>(`/central/productos/${p.id}`)).presentaciones[0].id;
        window.dispatchEvent(new Event("factpos:catalogo"));
      }
      await api("/central/nocturno/tipos-entrada", { metodo: "POST", cuerpo: { nombre: f.nombre.trim(), presentacionId, activo: true } });
      setNuevo(false); setF({ nombre: "", precio: "" }); aviso("Entrada creada."); void lista.recargar();
    } catch (e) { aviso((e as Error).message, "error"); }
    setGuardando(false);
  };
  const alternar = async (t: Tipo) => {
    try { await api(`/central/nocturno/tipos-entrada/${t.id}`, { metodo: "PUT", cuerpo: { nombre: t.nombre, presentacionId: t.presentacionId, activo: !t.activo } }); void lista.recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
  };
  return (
    <>
      <div className="fila-acciones" style={{ marginBottom: 10 }}><button className="boton primario" onClick={() => setNuevo(!nuevo)}>Nueva entrada</button></div>
      <Aviso texto={lista.error} />
      {nuevo && (
        <div className="panel" style={{ marginBottom: 12, maxWidth: 520 }}>
          <div className="dos-col">
            <label className="campo"><span>Nombre</span><input value={f.nombre} maxLength={50} placeholder="General, VIP, Lista, Cortesía…" onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
            <label className="campo"><span>Precio (ITBIS incluido; vacío = no cobra)</span><input className="numero" inputMode="decimal" value={f.precio} onChange={(e) => setF({ ...f, precio: e.target.value.replace(/[^\d.]/g, "") })} /></label>
          </div>
          <div className="fila-acciones">
            <button className="boton primario" disabled={guardando} onClick={() => void crear()}>{guardando ? "Creando…" : "Crear entrada"}</button>
            <button className="boton" onClick={() => setNuevo(false)}>Cancelar</button>
          </div>
        </div>
      )}
      <div className="panel">
        {!(lista.datos ?? []).length && !lista.cargando && <p className="suave">Todavía no hay entradas. Cree por ejemplo «General» con su precio y «Cortesía» sin precio.</p>}
        {(lista.datos ?? []).map((t) => (
          <div key={t.id} className="tarjeta" style={{ marginBottom: 8, opacity: t.activo ? 1 : 0.6, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <span><b>{t.nombre}</b> <span className="suave">· {t.presentacionId ? (t.precio ? dinero(t.precio) : "cobra") : "no cobra"}</span></span>
            <button className="boton" onClick={() => void alternar(t)}>{t.activo ? "Desactivar" : "Activar"}</button>
          </div>
        ))}
      </div>
    </>
  );
}

// ------------------------------------------------------------------------------------------------------------------ Comisiones de meseros
function Comisiones({ aviso }: { aviso: Aviso_ }) {
  const { sucursales } = useCatalogo();
  const [sucursalId, setSucursalId] = useState(sucursales[0]?.id ?? "");
  const [nocheId, setNocheId] = useState("");
  const noches = useDatos<Noche[]>(`/central/nocturno/noches${sucursalId ? `?sucursalId=${sucursalId}` : ""}`);
  const r = useDatos<{ pct: number; noche: { id: string; nombre: string; estado: string } | null; meseros: { usuarioId: string; nombre: string; ventas: string; cuentas: number; comision: string }[]; totalVentas: string; totalComision: string }>(
    `/central/nocturno/comisiones?${sucursalId ? `sucursalId=${sucursalId}&` : ""}${nocheId ? `nocheId=${nocheId}` : ""}`);
  const [pct, setPct] = useState<string | null>(null);
  const guardarPct = async () => {
    try { await api("/central/nocturno/comisiones", { metodo: "PUT", cuerpo: { meseroPct: num(pct ?? "0") } }); aviso("Porcentaje guardado."); setPct(null); void r.recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
  };
  const d = r.datos;
  return (
    <>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end", marginBottom: 10 }}>
        {sucursales.length > 1 && <label className="campo" style={{ margin: 0 }}><span>Sucursal</span>
          <select value={sucursalId} onChange={(e) => { setSucursalId(e.target.value); setNocheId(""); }}>{sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>}
        <label className="campo" style={{ margin: 0 }}><span>Noche</span>
          <select value={nocheId} onChange={(e) => setNocheId(e.target.value)}>
            <option value="">La más reciente</option>
            {(noches.datos ?? []).map((n) => <option key={n.id} value={n.id}>{n.nombre} · {fechaCorta(n.abiertoEn.slice(0, 10))}{n.estado === "ABIERTO" ? " (abierta)" : ""}</option>)}
          </select></label>
        <label className="campo" style={{ margin: 0 }}><span>Comisión del mesero (%)</span>
          <input className="numero" style={{ width: 90 }} inputMode="decimal" value={pct ?? String(d?.pct ?? 0)} onChange={(e) => setPct(e.target.value.replace(/[^\d.]/g, ""))} /></label>
        {pct !== null && <button className="boton primario" onClick={() => void guardarPct()}>Guardar %</button>}
      </div>
      <Aviso texto={r.error} />
      {d && !d.noche && <p className="suave">Todavía no hay noches. Abra una en «Puerta».</p>}
      {d?.noche && (
        <div className="panel">
          <h4 style={{ marginTop: 0 }}>{d.noche.nombre} {d.noche.estado === "ABIERTO" && <span className="suave pequeno">· sigue abierta, el cálculo crece con las cuentas que se cobren</span>}</h4>
          {!d.meseros.length && <p className="suave">Todavía no hay cuentas cobradas en esta noche.</p>}
          {d.meseros.map((m) => (
            <div key={m.usuarioId} style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", borderBottom: "1px solid var(--borde, #eee)", padding: "6px 0" }}>
              <span><b>{m.nombre}</b> <span className="suave pequeno">· {m.cuentas} {m.cuentas === 1 ? "cuenta" : "cuentas"} · vendió {dinero(m.ventas)}</span></span>
              <b>{dinero(m.comision)}</b>
            </div>
          ))}
          {d.meseros.length > 0 && <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 8 }}><span>Total vendido {dinero(d.totalVentas)}</span><b>Comisiones {dinero(d.totalComision)}</b></div>}
          <p className="suave pequeno" style={{ marginBottom: 0 }}>Se calcula sobre lo que cada mesero puso en las cuentas ya cobradas (cantidad × precio, antes de propina). No cuentan los productos anulados o de cortesía ni las ventas devueltas con nota de crédito.</p>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------------------------------------------------------ Pulseras de consumo
interface Pulsera { id: string; numero: string; codigo: string; cliente: string | null; cargado: string; saldo: string | null; venceEn: string | null; vigente: boolean }

/** Pulsera: etiqueta de 50 × 30 mm con el código de barras del vale. Con ese código se paga en la caja (campo del vale). */
async function imprimirPulsera(p: { numero: string; codigo: string; cliente: string | null }) {
  const barras = esCode128B(p.codigo) ? svgCode128(p.codigo, 1, 36).replace(/width="\d+" height="\d+"/, 'width="100%" height="36"') : "";
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  await imprimirHtml(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:50mm 30mm;margin:1mm}body{font:10px Arial,sans-serif;margin:0;text-align:center}.n{font-size:16px;font-weight:700}</style></head><body>
    <div class="n">Pulsera #${p.numero}</div>${p.cliente ? `<div>${esc(p.cliente.slice(0, 26))}</div>` : ""}${barras}<div style="letter-spacing:1px">${p.codigo}</div></body></html>`);
}

function Pulseras({ aviso }: { aviso: Aviso_ }) {
  const [buscar, setBuscar] = useState("");
  const lista = useDatos<Pulsera[]>(`/central/nocturno/pulseras${buscar.trim() ? `?buscar=${encodeURIComponent(buscar.trim())}` : ""}`);
  const cajas = useDatos<{ cajaId: string; caja: string; tipo?: string }[]>("/central/facturas/cajas-abiertas");
  const cajasOk = (cajas.datos ?? []).filter((c) => c.tipo !== "FACTURACION");
  const [nueva, setNueva] = useState(false);
  const [recargando, setRecargando] = useState<Pulsera | null>(null);
  const [f, setF] = useState({ cliente: "", monto: "", forma: "EFECTIVO", cajaId: "" });
  const [guardando, setGuardando] = useState(false);
  const caja = f.cajaId || cajasOk[0]?.cajaId || "";
  const cuerpoPago = () => ({ monto: num(f.monto).toFixed(2), formaPago: f.forma, ...(f.forma === "EFECTIVO" && caja ? { cajaId: caja } : {}) });
  const crear = async () => {
    setGuardando(true);
    try {
      const r = await api<{ numero: string; codigo: string }>("/central/nocturno/pulseras", { metodo: "POST", cuerpo: { ...cuerpoPago(), clienteNombre: f.cliente.trim() || null } });
      aviso(`Pulsera #${r.numero} creada con RD$ ${num(f.monto).toFixed(2)}. Código ${r.codigo}.`);
      void imprimirPulsera({ numero: r.numero, codigo: r.codigo, cliente: f.cliente.trim() || null }).catch(() => {});
      setNueva(false); setF({ cliente: "", monto: "", forma: "EFECTIVO", cajaId: "" }); void lista.recargar();
    } catch (e) { aviso((e as Error).message, "error"); }
    setGuardando(false);
  };
  const recargar = async () => {
    if (!recargando) return;
    setGuardando(true);
    try {
      const r = await api<{ saldo: string }>(`/central/nocturno/pulseras/${recargando.id}/recargar`, { metodo: "POST", cuerpo: cuerpoPago() });
      aviso(`Pulsera #${recargando.numero} recargada: saldo RD$ ${Number(r.saldo).toFixed(2)}.`);
      setRecargando(null); setF({ cliente: "", monto: "", forma: "EFECTIVO", cajaId: "" }); void lista.recargar();
    } catch (e) { aviso((e as Error).message, "error"); }
    setGuardando(false);
  };
  const formaYCaja = (
    <>
      <label className="campo"><span>Monto (RD$)</span><input className="numero" inputMode="decimal" autoFocus value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value.replace(/[^\d.]/g, "") })} /></label>
      <label className="campo"><span>Pagó con</span>
        <select value={f.forma} onChange={(e) => setF({ ...f, forma: e.target.value })}><option value="EFECTIVO">Efectivo</option><option value="TARJETA">Tarjeta</option><option value="TRANSFERENCIA">Transferencia</option></select></label>
      {f.forma === "EFECTIVO" && cajasOk.length > 0 && <label className="campo"><span>Entra a la gaveta de</span>
        <select value={caja} onChange={(e) => setF({ ...f, cajaId: e.target.value })}>{cajasOk.map((c) => <option key={c.cajaId} value={c.cajaId}>{c.caja}</option>)}</select></label>}
      {f.forma === "EFECTIVO" && cajasOk.length === 0 && <p className="texto-error pequeno">No hay una caja abierta: el efectivo no quedará anotado en ninguna gaveta.</p>}
    </>
  );
  return (
    <>
      <div className="fila-acciones" style={{ marginBottom: 10 }}>
        <button className="boton primario" onClick={() => { setNueva(!nueva); setRecargando(null); }}>Nueva pulsera</button>
        <input style={{ maxWidth: 260 }} placeholder="Buscar por cliente, número o código" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
      </div>
      <Aviso texto={lista.error} />
      {(nueva || recargando) && (
        <div className="panel" style={{ marginBottom: 12, maxWidth: 460 }}>
          <h3 style={{ marginTop: 0 }}>{recargando ? `Recargar pulsera #${recargando.numero}${recargando.cliente ? ` · ${recargando.cliente}` : ""}` : "Nueva pulsera"}</h3>
          {nueva && <label className="campo"><span>Cliente (opcional)</span><input value={f.cliente} maxLength={80} onChange={(e) => setF({ ...f, cliente: e.target.value })} /></label>}
          {formaYCaja}
          <p className="suave pequeno">La pulsera es un saldo prepagado: en la caja se paga escribiendo o escaneando su código en el campo del vale. Vale hasta 2 días después de la última carga.</p>
          <div className="fila-acciones">
            <button className="boton primario" disabled={guardando || !(num(f.monto) > 0)} onClick={() => void (recargando ? recargar() : crear())}>{guardando ? "Guardando…" : recargando ? "Recargar" : "Crear e imprimir"}</button>
            <button className="boton" onClick={() => { setNueva(false); setRecargando(null); }}>Cancelar</button>
          </div>
        </div>
      )}
      {!(lista.datos ?? []).length && !lista.cargando && <p className="suave">Todavía no hay pulseras.</p>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(290px,1fr))", gap: 10 }}>
        {(lista.datos ?? []).map((p) => (
          <div key={p.id} className="tarjeta" style={{ margin: 0, opacity: p.vigente ? 1 : 0.65 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b>#{p.numero}{p.cliente ? ` · ${p.cliente}` : ""}</b><span className="suave pequeno" style={{ letterSpacing: 1 }}>{p.codigo}</span></div>
            <div>Saldo: <b>{p.saldo !== null ? dinero(p.saldo) : "sin conexión"}</b> <span className="suave pequeno">· cargado {dinero(p.cargado)}</span></div>
            {p.venceEn && <div className={p.vigente ? "suave pequeno" : "texto-error pequeno"}>{p.vigente ? "Vale hasta " : "Venció el "}{fechaCorta(p.venceEn)}</div>}
            <div className="fila-acciones" style={{ marginTop: 6 }}>
              <button className="boton primario" onClick={() => { setRecargando(p); setNueva(false); setF({ cliente: "", monto: "", forma: "EFECTIVO", cajaId: "" }); }}>Recargar</button>
              <button className="boton" onClick={() => void imprimirPulsera(p).catch((e) => aviso((e as Error).message, "error"))}>Imprimir</button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// ------------------------------------------------------------------------------------------------------------------ Promotores
function Promotores({ aviso }: { aviso: Aviso_ }) {
  const lista = useDatos<{ id: string; nombre: string; telefono: string | null; comisionMesa: string; activo: boolean }[]>("/central/nocturno/promotores");
  const [desde, setDesde] = useState(hoyRD().slice(0, 8) + "01");
  const [hasta, setHasta] = useState(hoyRD());
  const rep = useDatos<{ promotores: { id: string; nombre: string; comisionMesa: string; mesas: number; personas: number; comision: string }[]; totalMesas: number; totalComision: string }>(
    `/central/nocturno/promotores/reporte?desde=${desde}&hasta=${hasta}`);
  const [nuevo, setNuevo] = useState(false);
  const [f, setF] = useState({ nombre: "", telefono: "", comision: "" });
  const crear = async () => {
    try { await api("/central/nocturno/promotores", { metodo: "POST", cuerpo: { nombre: f.nombre.trim(), telefono: f.telefono.trim() || null, comisionMesa: num(f.comision).toFixed(2) } }); setNuevo(false); setF({ nombre: "", telefono: "", comision: "" }); aviso("Promotor creado."); void lista.recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
  };
  const alternar = async (p: { id: string; nombre: string; telefono: string | null; comisionMesa: string; activo: boolean }) => {
    try { await api(`/central/nocturno/promotores/${p.id}`, { metodo: "PUT", cuerpo: { nombre: p.nombre, telefono: p.telefono, comisionMesa: p.comisionMesa, activo: !p.activo } }); void lista.recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
  };
  return (
    <>
      <div className="fila-acciones" style={{ marginBottom: 10 }}><button className="boton primario" onClick={() => setNuevo(!nuevo)}>Nuevo promotor</button></div>
      <Aviso texto={lista.error} />
      {nuevo && (
        <div className="panel" style={{ marginBottom: 12, maxWidth: 560 }}>
          <div className="dos-col">
            <label className="campo"><span>Nombre</span><input value={f.nombre} maxLength={80} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
            <label className="campo"><span>Teléfono</span><input inputMode="tel" value={f.telefono} maxLength={30} onChange={(e) => setF({ ...f, telefono: e.target.value })} /></label>
            <label className="campo"><span>Gana por cada mesa que llega (RD$)</span><input className="numero" inputMode="decimal" value={f.comision} onChange={(e) => setF({ ...f, comision: e.target.value.replace(/[^\d.]/g, "") })} /></label>
          </div>
          <div className="fila-acciones"><button className="boton primario" disabled={f.nombre.trim().length < 2} onClick={() => void crear()}>Crear promotor</button><button className="boton" onClick={() => setNuevo(false)}>Cancelar</button></div>
        </div>
      )}
      <div className="panel" style={{ marginBottom: 12 }}>
        {!(lista.datos ?? []).length && !lista.cargando && <p className="suave">Todavía no hay promotores. Al crear una reserva puede asignarle uno.</p>}
        {(lista.datos ?? []).map((p) => (
          <div key={p.id} className="tarjeta" style={{ marginBottom: 8, opacity: p.activo ? 1 : 0.6, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <span><b>{p.nombre}</b> <span className="suave">· {dinero(p.comisionMesa)} por mesa{p.telefono ? ` · ${p.telefono}` : ""}</span></span>
            <button className="boton" onClick={() => void alternar(p)}>{p.activo ? "Desactivar" : "Activar"}</button>
          </div>
        ))}
      </div>
      <div className="panel">
        <h4 style={{ marginTop: 0 }}>Mesas que llegaron</h4>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
          <label className="campo" style={{ margin: 0 }}><span>Desde</span><input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
          <label className="campo" style={{ margin: 0 }}><span>Hasta</span><input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        </div>
        <Aviso texto={rep.error} />
        {rep.datos && !rep.datos.promotores.length && <p className="suave">No hay mesas con promotor marcadas «Llegó» en ese rango.</p>}
        {(rep.datos?.promotores ?? []).map((p) => (
          <div key={p.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", borderBottom: "1px solid var(--borde, #eee)", padding: "6px 0" }}>
            <span><b>{p.nombre}</b> <span className="suave pequeno">· {p.mesas} {p.mesas === 1 ? "mesa" : "mesas"} · {p.personas} personas · {dinero(p.comisionMesa)} c/u</span></span><b>{dinero(p.comision)}</b>
          </div>
        ))}
        {!!rep.datos?.promotores.length && <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 8 }}><span>{rep.datos.totalMesas} mesas</span><b>Total {dinero(rep.datos.totalComision)}</b></div>}
        <p className="suave pequeno" style={{ marginBottom: 0 }}>Cuenta las reservas marcadas «Llegó» con ese promotor, por la fecha de la reserva.</p>
      </div>
    </>
  );
}


// ------------------------------------------------------------------------------------------------------------------ Entradas con QR
interface TicketQR { id: string; codigo: string; fecha: string; clase: "VENTA" | "CORTESIA" | "INVITADO"; estado: "EMITIDO" | "ADENTRO" | "SALIO" | "ANULADO"; nombre: string | null; tipo: string | null; primeraEntradaEn: string | null; anuladoMotivo: string | null }
const CLASE_QR: Record<string, string> = { VENTA: "Venta", CORTESIA: "Cortesía", INVITADO: "Lista de invitados" };
const ESTADO_QR: Record<string, string> = { EMITIDO: "Sin usar", ADENTRO: "Adentro", SALIO: "Salió", ANULADO: "Anulada" };

/** Hoja con las entradas (QR + código) para imprimir o guardar como PDF: 4 por fila. */
async function imprimirEntradasQR(codigos: { codigo: string; nombre: string | null; clase: string; tipo: string | null }[], fecha: string, negocio: string) {
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const fichas = await Promise.all(codigos.map(async (c) => `<div class="f"><div class="t">${esc(negocio)}</div><img src="${await QRCode.toDataURL(c.codigo, { margin: 1, width: 180 })}" width="110" height="110"/>
    <div class="c">${c.codigo}</div><div>${esc(c.tipo ?? CLASE_QR[c.clase] ?? "")}${c.nombre ? ` · ${esc(c.nombre)}` : ""}</div><div class="s">Válida el ${fechaCorta(fecha)} · un solo uso</div></div>`));
  await imprimirHtml(`<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:8mm}body{font:11px Arial,sans-serif;margin:0}.g{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
    .f{border:1px dashed #888;padding:6px;text-align:center;break-inside:avoid}.t{font-weight:700;font-size:12px}.c{letter-spacing:1px;font-weight:700;margin-top:2px}.s{color:#555;font-size:9px;margin-top:2px}</style></head><body><div class="g">${fichas.join("")}</div></body></html>`);
}

function EntradasQR({ aviso }: { aviso: Aviso_ }) {
  const { sucursales } = useCatalogo();
  const [sucursalId, setSucursalId] = useState(sucursales[0]?.id ?? "");
  const q = sucursalId ? `?sucursalId=${sucursalId}` : "";
  const noche = useDatos<Noche | null>(`/central/nocturno/noche${q}`);
  const tipos = useDatos<Tipo[]>("/central/nocturno/tipos-entrada");
  const cajas = useDatos<{ cajaId: string; caja: string; tipo?: string; sucursalId: string }[]>("/central/facturas/cajas-abiertas");
  const [buscar, setBuscar] = useState("");
  const lista = useDatos<TicketQR[]>(`/central/nocturno/tickets${q}${buscar.trim() ? `${q ? "&" : "?"}buscar=${encodeURIComponent(buscar.trim())}` : ""}`);
  const tiposOk = (tipos.datos ?? []).filter((t) => t.activo);
  const cajasSuc = (cajas.datos ?? []).filter((c) => c.tipo !== "FACTURACION" && (!sucursalId || c.sucursalId === sucursalId));
  const [f, setF] = useState({ clase: "VENTA", tipoId: "", cantidad: "1", nombre: "", fecha: hoyRD(), cajaId: "" });
  const [emitiendo, setEmitiendo] = useState(false);
  const tipoSel = tiposOk.find((t) => t.id === f.tipoId) ?? (f.clase === "VENTA" ? tiposOk.find((t) => t.presentacionId) : tiposOk[0]);
  const cant = Math.max(1, Math.min(200, Math.round(num(f.cantidad)) || 1));
  const caja = f.cajaId || cajasSuc[0]?.cajaId || "";
  const emitir = async () => {
    setEmitiendo(true);
    try {
      let porCobrarId: string | undefined;
      if (f.clase === "VENTA") {
        if (!tipoSel?.presentacionId) throw new Error("Elija un tipo de entrada con precio.");
        if (!caja) throw new Error("Abra una caja para cobrar las entradas.");
        const r = await api<{ id: string }>("/central/por-cobrar", { metodo: "POST", cuerpo: { cajaId: caja, items: [{ presentacionId: tipoSel.presentacionId, cantidad: String(cant) }], origen: "NOCTURNO", referencia: `Entrada ${tipoSel.nombre} (QR)` } });
        porCobrarId = r.id;
      }
      const r = await api<{ fecha: string; tickets: { id: string; codigo: string }[] }>("/central/nocturno/tickets", { metodo: "POST", cuerpo: {
        clase: f.clase, cantidad: cant, fecha: f.fecha, nombre: f.nombre.trim() || null, ...(tipoSel ? { tipoEntradaId: tipoSel.id } : {}), ...(porCobrarId ? { porCobrarId } : {}), ...(sucursalId ? { sucursalId } : {}) } });
      aviso(`${r.tickets.length} ${r.tickets.length === 1 ? "entrada emitida" : "entradas emitidas"}.${porCobrarId ? " El cobro quedó en la caja." : ""}`);
      await imprimirEntradasQR(r.tickets.map((t) => ({ codigo: t.codigo, nombre: f.nombre.trim() || null, clase: f.clase, tipo: tipoSel?.nombre ?? null })), r.fecha, noche.datos?.nombre ?? "Entrada");
      setF({ ...f, nombre: "", cantidad: "1" }); void lista.recargar();
    } catch (e) { aviso((e as Error).message, "error"); }
    setEmitiendo(false);
  };
  // Puerta: el lector de códigos escribe el código y pulsa Enter
  const campo = useRef<HTMLInputElement>(null);
  const [codigo, setCodigo] = useState("");
  const [accion, setAccion] = useState<"ENTRA" | "SALE">("ENTRA");
  const [reingreso, setReingreso] = useState(false);
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string } | null>(null);
  const escanear = async (forzar = false) => {
    const c = codigo.trim();
    if (!c || !noche.datos) return;
    try {
      const r = await api<{ nombre: string | null; clase: string; dentro: number }>(`/central/nocturno/noche/${noche.datos.id}/escanear`, { metodo: "POST", cuerpo: { codigo: c, accion, reingreso, forzar } });
      setResultado({ ok: true, texto: `${accion === "ENTRA" ? "PUEDE PASAR" : "SALIDA REGISTRADA"} · ${CLASE_QR[r.clase] ?? r.clase}${r.nombre ? ` · ${r.nombre}` : ""} · adentro: ${r.dentro}` });
      setCodigo(""); void lista.recargar(); void noche.recargar();
    } catch (e) {
      const m = (e as Error).message;
      if (m.startsWith("AFORO:") && !forzar && confirm(`${m.replace("AFORO: ", "")}\n\n¿Dejar entrar de todos modos?`)) return escanear(true);
      setResultado({ ok: false, texto: m }); setCodigo("");
    }
    campo.current?.focus();
  };
  const [anulando, setAnulando] = useState<{ id: string; motivo: string } | null>(null);
  const anular = async () => {
    if (!anulando) return;
    try { await api(`/central/nocturno/tickets/${anulando.id}/anular`, { metodo: "POST", cuerpo: { motivo: anulando.motivo } }); setAnulando(null); void lista.recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
  };
  const datos = lista.datos ?? [];
  const cuenta = (e: string) => datos.filter((t) => t.estado === e).length;
  return (
    <>
      {sucursales.length > 1 && <label className="campo" style={{ maxWidth: 260 }}><span>Sucursal</span>
        <select value={sucursalId} onChange={(e) => setSucursalId(e.target.value)}>{sucursales.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>}
      <div className="panel" style={{ marginBottom: 12, maxWidth: 720 }}>
        <h3 style={{ marginTop: 0 }}>Puerta · escanear entrada</h3>
        {!noche.datos && <p className="suave">Abra la noche en la pestaña Puerta para escanear.</p>}
        {noche.datos && <>
          <div className="fila-acciones" style={{ marginBottom: 8 }}>
            <input ref={campo} autoFocus style={{ maxWidth: 260, letterSpacing: 1, textTransform: "uppercase" }} placeholder="Escanee o escriba el código" value={codigo}
              onChange={(e) => setCodigo(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void escanear(); }} />
            <button className={"boton" + (accion === "ENTRA" ? " primario" : "")} onClick={() => setAccion("ENTRA")}>Entrada</button>
            <button className={"boton" + (accion === "SALE" ? " primario" : "")} onClick={() => setAccion("SALE")}>Salida</button>
            <label className="pequeno"><input type="checkbox" checked={reingreso} onChange={(e) => setReingreso(e.target.checked)} /> Reingreso autorizado</label>
            <button className="boton" disabled={!codigo.trim()} onClick={() => void escanear()}>Validar</button>
          </div>
          {resultado && <div style={{ padding: "10px 12px", borderRadius: 8, fontWeight: 700, background: resultado.ok ? "#dcfce7" : "#fee2e2", color: resultado.ok ? "#14532d" : "#7f1d1d" }}>{resultado.texto}</div>}
          <p className="suave pequeno" style={{ margin: "6px 0 0" }}>Adentro ahora: <b>{noche.datos.entraron - noche.datos.salieron}</b>{noche.datos.aforo ? ` de ${noche.datos.aforo}` : ""}. Un código solo entra una vez; para volver a entrar después de salir marque «Reingreso autorizado».</p>
        </>}
      </div>
      <div className="panel" style={{ marginBottom: 12, maxWidth: 720 }}>
        <h3 style={{ marginTop: 0 }}>Emitir entradas con código QR</h3>
        <div className="dos-col">
          <label className="campo"><span>Clase</span><select value={f.clase} onChange={(e) => setF({ ...f, clase: e.target.value })}>
            <option value="VENTA">Venta (preventa, se cobra en caja)</option><option value="CORTESIA">Cortesía</option><option value="INVITADO">Lista de invitados</option></select></label>
          <label className="campo"><span>Tipo de entrada</span><select value={tipoSel?.id ?? ""} onChange={(e) => setF({ ...f, tipoId: e.target.value })}>
            {(f.clase === "VENTA" ? tiposOk.filter((t) => t.presentacionId) : tiposOk).map((t) => <option key={t.id} value={t.id}>{t.nombre}{t.precio ? ` · ${dinero(t.precio)}` : ""}</option>)}</select></label>
          <label className="campo"><span>Cantidad</span><input className="numero" inputMode="numeric" value={f.cantidad} onChange={(e) => setF({ ...f, cantidad: e.target.value.replace(/\D/g, "") })} /></label>
          <label className="campo"><span>Válida para la noche del</span><input type="date" min={hoyRD()} value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
          <label className="campo"><span>Nombre (opcional)</span><input value={f.nombre} maxLength={80} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
          {f.clase === "VENTA" && cajasSuc.length > 0 && <label className="campo"><span>Cobrar en</span><select value={caja} onChange={(e) => setF({ ...f, cajaId: e.target.value })}>{cajasSuc.map((c) => <option key={c.cajaId} value={c.cajaId}>{c.caja}</option>)}</select></label>}
        </div>
        <button className="boton primario" disabled={emitiendo || (f.clase === "VENTA" && !tipoSel?.presentacionId)} onClick={() => void emitir()}>{emitiendo ? "Emitiendo…" : `Emitir ${cant} ${cant === 1 ? "entrada" : "entradas"} e imprimir`}</button>
      </div>
      <div className="fila-acciones" style={{ marginBottom: 8 }}>
        <input style={{ maxWidth: 260 }} placeholder="Buscar por código o nombre" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <span className="suave pequeno">Emitidas: {datos.length} · sin usar {cuenta("EMITIDO")} · adentro {cuenta("ADENTRO")} · salieron {cuenta("SALIO")} · anuladas {cuenta("ANULADO")}</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 8 }}>
        {datos.map((t) => (
          <div key={t.id} className="tarjeta" style={{ margin: 0, opacity: t.estado === "ANULADO" ? 0.55 : 1 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b style={{ letterSpacing: 1 }}>{t.codigo}</b><span className="suave pequeno">{ESTADO_QR[t.estado]}</span></div>
            <div className="pequeno">{t.tipo ?? CLASE_QR[t.clase]}{t.nombre ? ` · ${t.nombre}` : ""} · {fechaCorta(t.fecha)}</div>
            {t.anuladoMotivo && <div className="suave pequeno">Anulada: {t.anuladoMotivo}</div>}
            {anulando?.id === t.id && (
              <div className="fila-acciones" style={{ marginTop: 6 }}>
                <input autoFocus style={{ flex: 1 }} maxLength={200} placeholder="Motivo de la anulación" value={anulando.motivo} onChange={(e) => setAnulando({ ...anulando, motivo: e.target.value })} />
                <button className="boton chico primario" disabled={anulando.motivo.trim().length < 3} onClick={() => void anular()}>Confirmar</button>
                <button className="boton chico" onClick={() => setAnulando(null)}>No</button>
              </div>
            )}
            <div className="fila-acciones" style={{ marginTop: 6 }}>
              <button className="boton chico" onClick={() => void imprimirEntradasQR([{ codigo: t.codigo, nombre: t.nombre, clase: t.clase, tipo: t.tipo }], t.fecha, noche.datos?.nombre ?? "Entrada")}>Reimprimir</button>
              {t.estado === "EMITIDO" && <button className="boton chico" onClick={() => setAnulando({ id: t.id, motivo: "" })}>Anular</button>}
            </div>
          </div>
        ))}
      </div>
      {!datos.length && !lista.cargando && <p className="suave">No hay entradas emitidas para hoy.</p>}
    </>
  );
}
// ------------------------------------------------------------------------------------------------------------------ Tragos en ml (recetas y botellas abiertas)
interface RecetaMl { id: string; presentacionId: string; nombre: string; activo: boolean; ingredientes: { presentacionId: string; producto: string; ml: string }[] }
interface ProdMl { presentacionId: string; nombre: string; volumenMl: string | null }
interface BotellaMl { presentacionId: string; producto: string; volumenMl: string; consumoMl: string; botellasEquivalentes: string; apertura: string | null; cierre: string | null; esperado: string | null; diferencia: string | null; valorDiferencia: string | null }

function TragosMl({ aviso }: { aviso: Aviso_ }) {
  const recetas = useDatos<RecetaMl[]>("/central/nocturno/recetas");
  const consumo = useDatos<{ noche: { id: string; nombre: string; estado: string } | null; botellas: BotellaMl[] }>("/central/nocturno/consumo-ml");
  const [editando, setEditando] = useState<{ trago: ProdMl | null; nombre: string; ings: { p: ProdMl; ml: string }[] } | null>(null);
  const [qTrago, setQTrago] = useState("");
  const [qBot, setQBot] = useState("");
  const tragos = useDatos<ProdMl[]>(editando && !editando.trago && qTrago.trim().length >= 2 ? `/central/nocturno/productos-ml?buscar=${encodeURIComponent(qTrago.trim())}` : null, [qTrago]);
  const botellas = useDatos<ProdMl[]>(editando && qBot.trim().length >= 2 ? `/central/nocturno/productos-ml?soloBotellas=true&buscar=${encodeURIComponent(qBot.trim())}` : null, [qBot]);
  const [conteo, setConteo] = useState<Record<string, string>>({});
  const [momento, setMomento] = useState<"APERTURA" | "CIERRE">("APERTURA");
  const guardar = async () => {
    if (!editando?.trago) return;
    try {
      await api("/central/nocturno/recetas", { metodo: "PUT", cuerpo: { presentacionId: editando.trago.presentacionId, nombre: editando.nombre.trim() || editando.trago.nombre, ingredientes: editando.ings.map((i) => ({ presentacionId: i.p.presentacionId, ml: num(i.ml) })) } });
      aviso("Receta guardada."); setEditando(null); setQTrago(""); setQBot(""); void recetas.recargar(); void consumo.recargar();
    } catch (e) { aviso((e as Error).message, "error"); }
  };
  const contar = async () => {
    const n = consumo.datos?.noche;
    if (!n) return;
    const items = Object.entries(conteo).filter(([, v]) => v.trim() !== "").map(([presentacionId, v]) => ({ presentacionId, ml: num(v) }));
    if (!items.length) return;
    try { await api(`/central/nocturno/noche/${n.id}/conteo-ml`, { metodo: "PUT", cuerpo: { momento, items } }); aviso(`Conteo de ${momento === "APERTURA" ? "apertura" : "cierre"} guardado.`); setConteo({}); void consumo.recargar(); }
    catch (e) { aviso((e as Error).message, "error"); }
  };
  const ml = (v: string | null) => (v === null ? "—" : `${Number(v).toLocaleString("es-DO")} ml`);
  return (
    <>
      <p className="suave" style={{ maxWidth: 760 }}>Defina cuántos ml lleva cada trago o cóctel. Al cerrar la noche, el sistema calcula cuánto licor debió salir de cada botella y lo compara con lo que usted cuenta. Es solo control: no cambia cómo se descuenta el inventario. La botella debe tener su volumen (ml) en la ficha del producto.</p>
      <div className="fila-acciones" style={{ marginBottom: 10 }}><button className="boton primario" onClick={() => setEditando({ trago: null, nombre: "", ings: [] })}>Nueva receta</button></div>
      {editando && (
        <div className="panel" style={{ marginBottom: 12, maxWidth: 720 }}>
          {!editando.trago ? <>
            <label className="campo"><span>Trago o cóctel que se vende</span><input autoFocus placeholder="Buscar producto (mínimo 2 letras)" value={qTrago} onChange={(e) => setQTrago(e.target.value)} /></label>
            {(tragos.datos ?? []).map((p) => <button key={p.presentacionId} className="boton chico" style={{ margin: "0 6px 6px 0" }} onClick={() => setEditando({ ...editando, trago: p, nombre: p.nombre })}>{p.nombre}</button>)}
          </> : <>
            <h4 style={{ marginTop: 0 }}>{editando.trago.nombre}</h4>
            {editando.ings.map((i, k) => (
              <div key={i.p.presentacionId} className="fila-acciones" style={{ marginBottom: 6 }}>
                <span style={{ flex: 1 }}>{i.p.nombre} <span className="suave pequeno">({ml(i.p.volumenMl)} la botella)</span></span>
                <input className="numero" style={{ width: 90 }} inputMode="decimal" value={i.ml} onChange={(e) => setEditando({ ...editando, ings: editando.ings.map((x, j) => (j === k ? { ...x, ml: e.target.value.replace(/[^\d.]/g, "") } : x)) })} /> <span className="suave">ml</span>
                <button className="boton chico" onClick={() => setEditando({ ...editando, ings: editando.ings.filter((_, j) => j !== k) })}>Quitar</button>
              </div>
            ))}
            <label className="campo"><span>Agregar botella</span><input placeholder="Buscar botella (ron, whisky…)" value={qBot} onChange={(e) => setQBot(e.target.value)} /></label>
            {(botellas.datos ?? []).map((p) => <button key={p.presentacionId} className="boton chico" style={{ margin: "0 6px 6px 0" }} disabled={editando.ings.some((i) => i.p.presentacionId === p.presentacionId)}
              onClick={() => { setEditando({ ...editando, ings: [...editando.ings, { p, ml: "50" }] }); setQBot(""); }}>{p.nombre}</button>)}
            <div className="fila-acciones" style={{ marginTop: 8 }}>
              <button className="boton primario" disabled={!editando.ings.length || editando.ings.some((i) => num(i.ml) <= 0)} onClick={() => void guardar()}>Guardar receta</button>
              <button className="boton" onClick={() => setEditando(null)}>Cancelar</button>
            </div>
          </>}
          {!editando.trago && <button className="boton" style={{ marginTop: 6 }} onClick={() => setEditando(null)}>Cancelar</button>}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: 10, marginBottom: 16 }}>
        {(recetas.datos ?? []).map((r) => (
          <div key={r.id} className="tarjeta" style={{ margin: 0 }}>
            <b>{r.nombre}</b>
            {r.ingredientes.map((i) => <div key={i.presentacionId} className="pequeno">{Number(i.ml)} ml · {i.producto}</div>)}
          </div>
        ))}
      </div>
      {!(recetas.datos ?? []).length && !recetas.cargando && <p className="suave">Todavía no hay recetas.</p>}
      <h3>Botellas de la noche{consumo.datos?.noche ? ` · ${consumo.datos.noche.nombre}` : ""}</h3>
      {!consumo.datos?.noche && <p className="suave">No hay una noche registrada todavía.</p>}
      {consumo.datos?.noche && !consumo.datos.botellas.length && <p className="suave">Cuando haya recetas, aquí sale cada botella con lo que debió salir y lo que hay.</p>}
      {!!consumo.datos?.botellas.length && <>
        <div className="fila-acciones" style={{ marginBottom: 8 }}>
          <button className={"boton" + (momento === "APERTURA" ? " primario" : "")} onClick={() => setMomento("APERTURA")}>Contar al abrir</button>
          <button className={"boton" + (momento === "CIERRE" ? " primario" : "")} onClick={() => setMomento("CIERRE")}>Contar al cerrar</button>
          <button className="boton" onClick={() => void contar()} disabled={!Object.values(conteo).some((v) => v.trim() !== "")}>Guardar conteo</button>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="tabla"><thead><tr><th>Botella</th><th>Abrió con</th><th>Debió salir</th><th>Debe quedar</th><th>Quedó</th><th>Diferencia</th><th>Contar ({momento === "APERTURA" ? "abrir" : "cerrar"}, ml)</th></tr></thead>
            <tbody>{consumo.datos.botellas.map((b) => (
              <tr key={b.presentacionId}>
                <td>{b.producto}<div className="suave pequeno">{ml(b.volumenMl)} la botella</div></td><td>{ml(b.apertura)}</td>
                <td>{ml(b.consumoMl)}<div className="suave pequeno">{b.botellasEquivalentes} botellas</div></td><td>{ml(b.esperado)}</td><td>{ml(b.cierre)}</td>
                <td style={{ color: b.diferencia && Number(b.diferencia) < 0 ? "#b91c1c" : undefined, fontWeight: 600 }}>{b.diferencia === null ? "—" : `${Number(b.diferencia) > 0 ? "+" : ""}${Number(b.diferencia).toLocaleString("es-DO")} ml`}{b.valorDiferencia && Number(b.valorDiferencia) !== 0 ? <div className="pequeno">{dinero(b.valorDiferencia)}</div> : null}</td>
                <td><input className="numero" style={{ width: 90 }} inputMode="decimal" value={conteo[b.presentacionId] ?? ""} onChange={(e) => setConteo({ ...conteo, [b.presentacionId]: e.target.value.replace(/[^\d.]/g, "") })} /></td>
              </tr>))}</tbody></table>
        </div>
        <p className="suave pequeno">Diferencia negativa = falta licor (derrame, cortesía sin registrar o pérdida). Solo cuenta lo vendido en cuentas de mesa; las botellas completas que se venden cerradas no entran aquí.</p>
      </>}
    </>
  );
}

// ------------------------------------------------------------------------------------------------------------------ Resumen de la noche
interface FilaRes { nombre: string; importe: string; cantidad: string; cuentas: number; margen: string | null }
function ResumenNoche() {
  const r = useDatos<{ noche: { id: string; nombre: string; estado: string; aforo: number } | null; puerta: { entraron: number; salieron: number; adentro: number };
    consumo: { total: string; cuentas: number; ticketPromedio: string; costo: string; margenPct: string | null; porPersona: string | null }; cuentasAbiertas: { n: number; pendiente: string };
    porHora: FilaRes[]; porMesa: FilaRes[]; porMesero: FilaRes[]; porProducto: FilaRes[] }>("/central/nocturno/resumen");
  const d = r.datos;
  if (!d) return <p className="suave">{r.error || "Cargando…"}</p>;
  if (!d.noche) return <p className="suave">Todavía no hay una noche registrada. Ábrala en la pestaña Puerta.</p>;
  const maxHora = Math.max(1, ...d.porHora.map((h) => Number(h.importe)));
  const hora12 = (h: string) => { const n = Number(h); return `${n % 12 === 0 ? 12 : n % 12} ${n < 12 ? "a. m." : "p. m."}`; };
  const Cifra = ({ t, v, s }: { t: string; v: string; s?: string }) => <div className="tarjeta" style={{ margin: 0 }}><div className="suave pequeno">{t}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{v}</div>{s && <div className="suave pequeno">{s}</div>}</div>;
  const Lista = ({ titulo, filas, margen }: { titulo: string; filas: FilaRes[]; margen?: boolean }) => (
    <div className="tarjeta" style={{ margin: 0 }}><b>{titulo}</b>
      {!filas.length && <div className="suave pequeno">Sin ventas todavía.</div>}
      {filas.slice(0, 8).map((f) => <div key={f.nombre} style={{ display: "flex", justifyContent: "space-between", gap: 8 }} className="pequeno"><span>{f.nombre}{margen && f.margen ? <span className="suave"> · margen {f.margen}%</span> : null}</span><b>{dinero(f.importe)}</b></div>)}
    </div>);
  return (
    <>
      <p className="suave" style={{ marginTop: 0 }}>{d.noche.nombre} · {d.noche.estado === "ABIERTO" ? "abierta" : "cerrada"}. Consumo vendido en mesas, sin propina; lo anulado y lo devuelto no cuenta.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(190px,1fr))", gap: 10, marginBottom: 14 }}>
        <Cifra t="Adentro ahora" v={String(d.puerta.adentro)} s={`${d.puerta.entraron} entraron${d.noche.aforo ? ` · aforo ${d.noche.aforo}` : ""}`} />
        <Cifra t="Consumo" v={dinero(d.consumo.total)} s={d.consumo.margenPct ? `margen ${d.consumo.margenPct}%` : undefined} />
        <Cifra t="Cuentas cobradas" v={String(d.consumo.cuentas)} s={`promedio ${dinero(d.consumo.ticketPromedio)}`} />
        <Cifra t="Por persona" v={d.consumo.porPersona ? dinero(d.consumo.porPersona) : "—"} s="consumo ÷ entradas" />
        <Cifra t="Cuentas abiertas" v={String(d.cuentasAbiertas.n)} s={`pendiente ${dinero(d.cuentasAbiertas.pendiente)}`} />
      </div>
      <div className="tarjeta" style={{ margin: "0 0 14px" }}>
        <b>Ventas por hora</b>
        {!d.porHora.length && <div className="suave pequeno">Sin ventas todavía.</div>}
        {d.porHora.map((h) => (
          <div key={h.nombre} style={{ display: "grid", gridTemplateColumns: "70px 1fr 110px", gap: 8, alignItems: "center", margin: "3px 0" }} className="pequeno">
            <span>{hora12(h.nombre)}</span>
            <div style={{ background: "var(--borde, #e5e7eb)", borderRadius: 4, height: 10 }}><div style={{ width: `${Math.max(2, (Number(h.importe) / maxHora) * 100)}%`, background: "var(--acento, #0f766e)", height: 10, borderRadius: 4 }} /></div>
            <b style={{ textAlign: "right" }}>{dinero(h.importe)}</b>
          </div>))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: 10 }}>
        <Lista titulo="Por mesa" filas={d.porMesa} /><Lista titulo="Por mesero" filas={d.porMesero} /><Lista titulo="Productos más vendidos" filas={d.porProducto} margen />
      </div>
    </>
  );
}
