import { useState } from "react";
import { api, hoy } from "../api";
import { Aviso, Encabezado, Tabla, useDatos } from "../ui";
import { descripcionVehiculo, fechaDO } from "./AutoPaintVehiculos";

/**
 * AutoPaint · Recepción de vehículos: se recibe el vehículo en tres pasos (datos del cliente y del vehículo, inspección de la carrocería con los
 * daños marcados, y firma de quien lo entrega). Si la placa ya vino antes, sus datos se llenan solos. La recepción recibida no se borra.
 */
interface Catalogos { combustibles: string[]; tiposDano: string[]; serviciosDano: string[]; piezas: string[]; accesorios: string[] }
interface Fila { id: string; numero: string; estado: string; fecha: string; fechaPrometida: string | null; aseguradora: string | null; placa: string; marca: string; modelo: string; anio: number | null; color: string | null; propietario: string | null; danos: number }
interface Detalle { id: string; numero: string; estado: string; fecha: string; combustible: string; kilometraje: number | null; fechaPrometida: string | null; aseguradora: string | null; accesorios: string[]; observaciones: string | null; firmadoPor: string | null; firmadoEn: string | null; placa: string; chasis: string | null; marca: string; modelo: string; anio: number | null; color: string | null; propietario: string | null; documento: string | null; telefono: string | null; danos: Dano[] }
interface Dano { pieza: string; tipo: string; servicio: string; nota: string }
interface Conocido { placa: string; chasis: string | null; marca: string; modelo: string; anio: number | null; color: string | null; propietario: string | null; documento: string | null; telefono: string | null; visitas: number }

const COMBUSTIBLE: Record<string, string> = { VACIO: "Vacío", CUARTO: "1/4 de tanque", MEDIO: "1/2 tanque", TRES_CUARTOS: "3/4 de tanque", LLENO: "Lleno" };
const TIPO: Record<string, string> = { GOLPE: "Golpe", RAYON: "Rayón", ABOLLADURA: "Abolladura", PIEZA_ROTA: "Pieza rota", PIEZA_FALTANTE: "Pieza faltante" };
const SERVICIO: Record<string, string> = { PINTURA: "Pintura", DESABOLLADURA: "Desabolladura", AMBOS: "Desabolladura y pintura", REPUESTO: "Repuesto", PULIDO: "Pulido" };
const ESTADO: Record<string, string> = { BORRADOR: "Borrador", RECIBIDA: "Recibida", CANCELADA: "Cancelada" };
const codigo = (n: string) => `REC-${n.padStart(4, "0")}`;

export function AutoPaintRecepcion() {
  const [nueva, setNueva] = useState(false);
  const [ver, setVer] = useState<string | null>(null);
  const { datos, error, recargar } = useDatos<Fila[]>("/central/autopaint/recepciones");
  return (
    <>
      <Encabezado titulo="Recepción de vehículos" descripcion="Recibir el vehículo, marcar los daños en la carrocería y dejar firmada la entrega.">
        <button className="boton primario" onClick={() => setNueva(true)}>Nueva recepción</button>
      </Encabezado>
      {error && <Aviso texto={error} />}
      <Tabla
        tarjetas
        filas={datos ?? []}
        clave={(r) => r.id}
        vacio="Todavía no hay recepciones"
        columnas={[
          { titulo: "Recepción", valor: (r) => <button className="enlace" onClick={() => setVer(r.id)}><b>{codigo(r.numero)}</b></button> },
          { titulo: "Placa", valor: (r) => r.placa },
          { titulo: "Vehículo", valor: (r) => descripcionVehiculo(r) },
          { titulo: "Propietario", valor: (r) => r.propietario ?? "—" },
          { titulo: "Daños", valor: (r) => r.danos, der: true },
          { titulo: "Recibido", valor: (r) => fechaDO(r.fecha) },
          { titulo: "Prometida", valor: (r) => (r.fechaPrometida ? fechaDO(r.fechaPrometida + "T12:00:00") : "—") },
          { titulo: "Estado", valor: (r) => ESTADO[r.estado] ?? r.estado },
        ]}
      />
      {nueva && <FormRecepcion onCerrar={() => setNueva(false)} onGuardada={() => { setNueva(false); recargar(); }} />}
      {ver && <VerRecepcion id={ver} onCerrar={() => setVer(null)} />}
    </>
  );
}

function VerRecepcion({ id, onCerrar }: { id: string; onCerrar: () => void }) {
  const { datos: r, error } = useDatos<Detalle>(`/central/autopaint/recepciones/${id}`);
  return (
    <div className="fondo-modal" onMouseDown={onCerrar}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: 600 }}>
        {error && <Aviso texto={error} />}
        {r && (
          <>
            <h2 style={{ marginTop: 0 }}>{codigo(r.numero)} · {r.placa}</h2>
            <p className="suave" style={{ marginTop: -8 }}>{descripcionVehiculo(r)} · {ESTADO[r.estado] ?? r.estado}</p>
            <div className="dos-col">
              <div className="dato"><span className="suave pequeno">Propietario</span><div>{r.propietario ?? "—"} {r.telefono ? `· ${r.telefono}` : ""}</div></div>
              <div className="dato"><span className="suave pequeno">Combustible / kilometraje</span><div>{COMBUSTIBLE[r.combustible] ?? r.combustible}{r.kilometraje != null ? ` · ${r.kilometraje.toLocaleString("es-DO")} km` : ""}</div></div>
              <div className="dato"><span className="suave pequeno">Aseguradora</span><div>{r.aseguradora ?? "Particular"}</div></div>
              <div className="dato"><span className="suave pequeno">Accesorios</span><div>{r.accesorios.length ? r.accesorios.join(", ") : "—"}</div></div>
            </div>
            <h3>Daños ({r.danos.length})</h3>
            <Tabla filas={r.danos} clave={(d, i) => `${d.pieza}${i}`} vacio="Sin daños marcados"
              columnas={[{ titulo: "Pieza", valor: (d) => d.pieza }, { titulo: "Daño", valor: (d) => TIPO[d.tipo] ?? d.tipo }, { titulo: "Servicio", valor: (d) => SERVICIO[d.servicio] ?? d.servicio }, { titulo: "Nota", valor: (d) => d.nota ?? "" }]} />
            {r.observaciones && <p><b>Observaciones:</b> {r.observaciones}</p>}
            <p className="suave pequeno">{r.firmadoPor ? `Firmada por ${r.firmadoPor}${r.firmadoEn ? ` · ${new Date(r.firmadoEn).toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" })}` : ""}` : "Sin firma todavía"}</p>
            <div className="acciones-modal"><button className="boton" onClick={onCerrar}>Cerrar</button></div>
          </>
        )}
      </div>
    </div>
  );
}

/** Diagrama de la carrocería vista desde arriba (frente arriba): cada pieza se toca para marcar el daño. */
const DIAGRAMA: { pieza: string; x: number; y: number; w: number; h: number; r?: number }[] = [
  { pieza: "Bumper delantero", x: 52, y: 6, w: 96, h: 16, r: 6 },
  { pieza: "Bonete", x: 46, y: 26, w: 108, h: 68, r: 8 },
  { pieza: "Guardalodo delantero izq.", x: 16, y: 28, w: 26, h: 64, r: 6 },
  { pieza: "Guardalodo delantero der.", x: 158, y: 28, w: 26, h: 64, r: 6 },
  { pieza: "Parabrisas", x: 50, y: 98, w: 100, h: 24, r: 4 },
  { pieza: "Puerta delantera izq.", x: 16, y: 98, w: 26, h: 68, r: 4 },
  { pieza: "Puerta delantera der.", x: 158, y: 98, w: 26, h: 68, r: 4 },
  { pieza: "Techo", x: 50, y: 126, w: 100, h: 76, r: 4 },
  { pieza: "Puerta trasera izq.", x: 16, y: 170, w: 26, h: 66, r: 4 },
  { pieza: "Puerta trasera der.", x: 158, y: 170, w: 26, h: 66, r: 4 },
  { pieza: "Luneta", x: 50, y: 206, w: 100, h: 22, r: 4 },
  { pieza: "Guardalodo trasero izq.", x: 16, y: 240, w: 26, h: 60, r: 6 },
  { pieza: "Guardalodo trasero der.", x: 158, y: 240, w: 26, h: 60, r: 6 },
  { pieza: "Baúl", x: 46, y: 232, w: 108, h: 68, r: 8 },
  { pieza: "Bumper trasero", x: 52, y: 304, w: 96, h: 16, r: 6 },
];

function FormRecepcion({ onCerrar, onGuardada }: { onCerrar: () => void; onGuardada: () => void }) {
  const cat = useDatos<Catalogos>("/central/autopaint/catalogos");
  const [paso, setPaso] = useState(1);
  const [f, setF] = useState({
    placa: "", chasis: "", marca: "", modelo: "", anio: "", color: "", propietario: "", documento: "", telefono: "",
    combustible: "MEDIO", kilometraje: "", fechaPrometida: "", aseguradora: "", observaciones: "", firmadoPor: "",
  });
  const [accesorios, setAccesorios] = useState<string[]>([]);
  const [danos, setDanos] = useState<Dano[]>([]);
  const [conocido, setConocido] = useState<Conocido | null>(null);
  const [msg, setMsg] = useState("");
  const [guardando, setGuardando] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  const buscarPlaca = async () => {
    const p = f.placa.replace(/[^A-Za-z0-9]/g, "");
    if (p.length < 3) return;
    try {
      const v = await api<Conocido | null>(`/central/autopaint/placa/${encodeURIComponent(p)}`);
      setConocido(v);
      if (v) setF((x) => ({ ...x, chasis: v.chasis ?? "", marca: v.marca, modelo: v.modelo, anio: v.anio ? String(v.anio) : "", color: v.color ?? "", propietario: v.propietario ?? "", documento: v.documento ?? "", telefono: v.telefono ?? "" }));
    } catch { setConocido(null); }
  };
  const marcar = (pieza: string) => setDanos((d) => (d.some((x) => x.pieza === pieza) ? d : [...d, { pieza, tipo: "GOLPE", servicio: "PINTURA", nota: "" }]));
  const cambiar = (i: number, p: Partial<Dano>) => setDanos((d) => d.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const siguiente = () => {
    setMsg("");
    if (paso === 1 && (f.placa.replace(/[^A-Za-z0-9]/g, "").length < 3 || !f.marca.trim() || !f.modelo.trim())) { setMsg("Escriba la placa, la marca y el modelo"); return; }
    setPaso(paso + 1);
  };
  const guardar = async (estado: "BORRADOR" | "RECIBIDA") => {
    if (estado === "RECIBIDA" && !f.firmadoPor.trim()) { setMsg("Escriba el nombre de quien entrega el vehículo (firma)"); return; }
    setGuardando(true); setMsg("");
    try {
      await api("/central/autopaint/recepciones", {
        metodo: "POST",
        cuerpo: {
          vehiculo: {
            placa: f.placa, chasis: f.chasis.trim() || null, marca: f.marca, modelo: f.modelo, anio: f.anio ? Number(f.anio) : null, color: f.color.trim() || null,
            propietario: f.propietario.trim() || null, documento: f.documento.trim() || null, telefono: f.telefono.trim() || null,
          },
          combustible: f.combustible, kilometraje: f.kilometraje ? Number(f.kilometraje.replace(/\D/g, "")) : null, fechaPrometida: f.fechaPrometida || null,
          aseguradora: f.aseguradora.trim() || null, accesorios, observaciones: f.observaciones.trim() || null, firmadoPor: f.firmadoPor.trim() || null,
          danos: danos.map((d) => ({ ...d, nota: d.nota.trim() || null })), estado,
        },
      });
      onGuardada();
    } catch (e) { setMsg((e as Error).message); } finally { setGuardando(false); }
  };

  const pasos = ["Datos del cliente y vehículo", "Inspección de la carrocería", "Firma y entrega"];
  return (
    <div className="fondo-modal" onMouseDown={onCerrar}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: 760, width: "100%", maxHeight: "92vh", overflow: "auto" }}>
        <h2 style={{ marginTop: 0 }}>Nueva recepción</h2>
        <div className="chips" style={{ marginBottom: 12 }}>
          {pasos.map((t, i) => <span key={t} className={"chip" + (paso === i + 1 ? " activo" : "")}>{i + 1}. {t}</span>)}
        </div>

        {paso === 1 && (
          <>
            <div className="dos-col">
              <label className="campo"><span>Placa</span><input autoFocus value={f.placa} onChange={(e) => set("placa", e.target.value.toUpperCase())} onBlur={buscarPlaca} placeholder="A584213" /></label>
              <label className="campo"><span>Chasis (VIN)</span><input value={f.chasis} onChange={(e) => set("chasis", e.target.value.toUpperCase())} /></label>
            </div>
            {conocido && <Aviso tipo="info" texto={`Vehículo conocido: ${conocido.visitas} ${conocido.visitas === 1 ? "visita anterior" : "visitas anteriores"}. Los datos se llenaron solos.`} />}
            <div className="dos-col">
              <label className="campo"><span>Marca</span><input value={f.marca} onChange={(e) => set("marca", e.target.value)} /></label>
              <label className="campo"><span>Modelo</span><input value={f.modelo} onChange={(e) => set("modelo", e.target.value)} /></label>
            </div>
            <div className="dos-col">
              <label className="campo"><span>Año</span><input inputMode="numeric" value={f.anio} onChange={(e) => set("anio", e.target.value.replace(/\D/g, "").slice(0, 4))} /></label>
              <label className="campo"><span>Color</span><input value={f.color} onChange={(e) => set("color", e.target.value)} /></label>
            </div>
            <div className="dos-col">
              <label className="campo"><span>Propietario</span><input value={f.propietario} onChange={(e) => set("propietario", e.target.value)} /></label>
              <label className="campo"><span>Cédula o RNC</span><input value={f.documento} onChange={(e) => set("documento", e.target.value)} /></label>
            </div>
            <div className="dos-col">
              <label className="campo"><span>Teléfono</span><input value={f.telefono} onChange={(e) => set("telefono", e.target.value)} /></label>
              <label className="campo"><span>Kilometraje</span><input inputMode="numeric" value={f.kilometraje} onChange={(e) => set("kilometraje", e.target.value.replace(/\D/g, ""))} /></label>
            </div>
            <div className="dos-col">
              <label className="campo"><span>Combustible</span>
                <select value={f.combustible} onChange={(e) => set("combustible", e.target.value)}>{(cat.datos?.combustibles ?? Object.keys(COMBUSTIBLE)).map((c) => <option key={c} value={c}>{COMBUSTIBLE[c] ?? c}</option>)}</select></label>
              <label className="campo"><span>Fecha prometida de entrega</span><input type="date" min={hoy()} value={f.fechaPrometida} onChange={(e) => set("fechaPrometida", e.target.value)} /></label>
            </div>
            <label className="campo"><span>Aseguradora (si aplica)</span><input value={f.aseguradora} onChange={(e) => set("aseguradora", e.target.value)} placeholder="Ninguna · particular" /></label>
            <div className="campo"><span>Accesorios que deja</span>
              <div className="chips">
                {(cat.datos?.accesorios ?? []).map((a) => (
                  <button key={a} type="button" className={"chip" + (accesorios.includes(a) ? " activo" : "")} onClick={() => setAccesorios((x) => (x.includes(a) ? x.filter((y) => y !== a) : [...x, a]))}>{a}</button>
                ))}
              </div></div>
            <label className="campo"><span>Observaciones</span><input value={f.observaciones} onChange={(e) => set("observaciones", e.target.value)} /></label>
          </>
        )}

        {paso === 2 && (
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <div style={{ flex: "0 0 220px" }}>
              <p className="suave pequeno" style={{ marginTop: 0 }}>Toque la pieza para marcar el daño (vista desde arriba, frente arriba).</p>
              <svg viewBox="0 0 200 326" width="220" role="img" aria-label="Carrocería">
                {DIAGRAMA.map((p) => {
                  const marcada = danos.some((d) => d.pieza === p.pieza);
                  return (
                    <rect key={p.pieza} x={p.x} y={p.y} width={p.w} height={p.h} rx={p.r ?? 4} onClick={() => marcar(p.pieza)} style={{ cursor: "pointer" }}
                      fill={marcada ? "#fed7aa" : "#f1f5f9"} stroke={marcada ? "#c2410c" : "#94a3b8"} strokeWidth={marcada ? 2 : 1}><title>{p.pieza}</title></rect>
                  );
                })}
              </svg>
              <label className="campo"><span>Otra pieza</span>
                <select value="" onChange={(e) => e.target.value && marcar(e.target.value)}>
                  <option value="">Agregar…</option>
                  {(cat.datos?.piezas ?? []).filter((p) => !danos.some((d) => d.pieza === p)).map((p) => <option key={p}>{p}</option>)}
                </select></label>
            </div>
            <div style={{ flex: 1, minWidth: 260 }}>
              <h3 style={{ marginTop: 0 }}>Daños registrados ({danos.length})</h3>
              {!danos.length && <p className="suave">Sin daños marcados todavía. Si el vehículo llega sin daños, puede continuar.</p>}
              {danos.map((d, i) => (
                <div key={d.pieza} style={{ borderBottom: "1px solid var(--borde, #e2e8f0)", padding: "8px 0" }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}><b>{i + 1}. {d.pieza}</b><button className="enlace" onClick={() => setDanos((x) => x.filter((_, j) => j !== i))}>Quitar</button></div>
                  <div className="dos-col">
                    <select value={d.tipo} onChange={(e) => cambiar(i, { tipo: e.target.value })}>{(cat.datos?.tiposDano ?? []).map((t) => <option key={t} value={t}>{TIPO[t] ?? t}</option>)}</select>
                    <select value={d.servicio} onChange={(e) => cambiar(i, { servicio: e.target.value })}>{(cat.datos?.serviciosDano ?? []).map((t) => <option key={t} value={t}>{SERVICIO[t] ?? t}</option>)}</select>
                  </div>
                  <input style={{ width: "100%", marginTop: 6 }} placeholder="Nota (ej.: golpe y rayón profundo)" value={d.nota} onChange={(e) => cambiar(i, { nota: e.target.value })} />
                </div>
              ))}
            </div>
          </div>
        )}

        {paso === 3 && (
          <>
            <div className="dato" style={{ marginBottom: 12 }}>
              <b>{f.placa} · {descripcionVehiculo({ marca: f.marca, modelo: f.modelo, anio: f.anio ? Number(f.anio) : null, color: f.color })}</b>
              <div className="suave">{danos.length} {danos.length === 1 ? "daño marcado" : "daños marcados"} · {COMBUSTIBLE[f.combustible]}{f.kilometraje ? ` · ${Number(f.kilometraje).toLocaleString("es-DO")} km` : ""}</div>
            </div>
            <label className="campo"><span>Firma de recepción: nombre de quien entrega el vehículo</span>
              <input autoFocus value={f.firmadoPor} onChange={(e) => set("firmadoPor", e.target.value)} placeholder="Nombre completo" /></label>
            <p className="suave pequeno">Al firmar queda constancia del estado en que se recibió el vehículo, con la fecha y la hora.</p>
          </>
        )}

        {msg && <Aviso texto={msg} />}
        <div className="acciones-modal">
          <button className="boton" onClick={onCerrar}>Cancelar</button>
          {paso > 1 && <button className="boton" onClick={() => setPaso(paso - 1)}>Atrás</button>}
          {paso === 1 && <button className="boton" disabled={guardando} onClick={() => guardar("BORRADOR")}>Guardar borrador</button>}
          {paso < 3 && <button className="boton primario" onClick={siguiente}>Continuar</button>}
          {paso === 3 && <button className="boton primario" disabled={guardando} onClick={() => guardar("RECIBIDA")}>{guardando ? "Guardando…" : "Recibir vehículo"}</button>}
        </div>
      </div>
    </div>
  );
}
