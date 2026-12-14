import { useState } from "react";
import { api, puede, rd } from "../api";
import { Aviso, Encabezado, Tabla, useDatos } from "../ui";

/** Proveedores: a quién se le compra, cuánto se le ha comprado en el año y sus últimas compras. */
interface Fila { id: string; nombre: string; rnc: string | null; telefono: string | null; activo: boolean; ultimaCompra: string | null; totalAnio: string }
interface Ficha { id: string; nombre: string; rnc: string | null; telefono: string | null; activo: boolean; totalAnio: string; compras: { id: string; fecha: string; total: string; condicion: string; ncf: string | null }[] }

const fecha = (f: string | null) => (f ? new Date(f.slice(0, 10) + "T12:00:00").toLocaleDateString("es-DO") : "—");

export function Proveedores() {
  const [q, setQ] = useState("");
  const [inactivos, setInactivos] = useState(false);
  const [editar, setEditar] = useState<Fila | "nuevo" | null>(null);
  const [ver, setVer] = useState<string | null>(null);
  const edita = puede("admin.productos");
  const lista = useDatos<Fila[]>(`/central/proveedores?${new URLSearchParams({ ...(q ? { q } : {}), ...(inactivos ? { inactivos: "1" } : {}) })}`, [q, inactivos]);
  return (
    <>
      <Encabezado titulo="Proveedores" descripcion="A quién le compra, cuánto le ha comprado este año y sus últimas compras.">
        {edita && <button className="boton primario" onClick={() => setEditar("nuevo")}>Nuevo proveedor</button>}
      </Encabezado>
      <div className="fila-acciones" style={{ marginBottom: 12 }}>
        <input placeholder="Buscar por nombre, RNC o teléfono" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} />
        <label className="interruptor"><input type="checkbox" checked={inactivos} onChange={(e) => setInactivos(e.target.checked)} /><span>Mostrar inactivos</span></label>
      </div>
      {lista.error && <Aviso texto={lista.error} />}
      <Tabla
        filas={lista.datos ?? []}
        clave={(f) => f.id}
        vacio="Aún no hay proveedores. Se crean aquí o al registrar una compra."
        columnas={[
          { titulo: "Proveedor", valor: (f) => <button className="enlace" onClick={() => setVer(f.id)}>{f.nombre}{!f.activo && <span className="suave"> · inactivo</span>}</button> },
          { titulo: "Teléfono", valor: (f) => f.telefono ?? "—" },
          { titulo: "RNC", valor: (f) => f.rnc ?? "—" },
          { titulo: "Última compra", valor: (f) => fecha(f.ultimaCompra) },
          { titulo: "Comprado este año", valor: (f) => rd(f.totalAnio), der: true },
        ]}
      />
      {ver && <FichaProveedor id={ver} edita={edita} onCerrar={() => setVer(null)} onEditar={(p) => { setVer(null); setEditar(p); }} />}
      {editar && <FormProveedor prov={editar === "nuevo" ? null : editar} onCerrar={() => setEditar(null)} onGuardado={() => { setEditar(null); lista.recargar(); }} />}
    </>
  );
}

function FichaProveedor({ id, edita, onCerrar, onEditar }: { id: string; edita: boolean; onCerrar: () => void; onEditar: (p: Fila) => void }) {
  const { datos, error } = useDatos<Ficha>(`/central/proveedores/${id}`);
  const tel = datos?.telefono?.replace(/\D/g, "");
  return (
    <div className="fondo-modal" onMouseDown={onCerrar}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: 620 }}>
        {error && <Aviso texto={error} />}
        {datos && (
          <>
            <h2 style={{ marginTop: 0 }}>{datos.nombre}</h2>
            <p className="suave">{datos.telefono ?? "Sin teléfono"} · RNC {datos.rnc ?? "—"} · Comprado este año {rd(datos.totalAnio)}</p>
            <h3>Últimas compras</h3>
            <Tabla filas={datos.compras} clave={(c) => c.id} vacio="Todavía no se le ha comprado"
              columnas={[
                { titulo: "Fecha", valor: (c) => fecha(c.fecha) },
                { titulo: "NCF", valor: (c) => c.ncf ?? "—" },
                { titulo: "Condición", valor: (c) => (c.condicion === "CREDITO" ? "Crédito" : "Contado") },
                { titulo: "Total", valor: (c) => rd(c.total), der: true },
              ]} />
          </>
        )}
        <div className="acciones-modal">
          {tel && <a className="boton" href={`https://wa.me/${tel.length === 10 ? "1" + tel : tel}`} target="_blank" rel="noreferrer">WhatsApp</a>}
          {edita && datos && <button className="boton" onClick={() => onEditar({ ...datos, ultimaCompra: null })}>Editar datos</button>}
          <button className="boton primario" onClick={onCerrar}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}

function FormProveedor({ prov, onCerrar, onGuardado }: { prov: Fila | null; onCerrar: () => void; onGuardado: () => void }) {
  const [f, setF] = useState({ nombre: prov?.nombre ?? "", rnc: prov?.rnc ?? "", telefono: prov?.telefono ?? "", activo: prov?.activo ?? true });
  const [msg, setMsg] = useState("");
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    setGuardando(true); setMsg("");
    try {
      const cuerpo = { nombre: f.nombre, rnc: f.rnc.replace(/\D/g, "") || null, telefono: f.telefono.trim() || null };
      if (prov) await api(`/central/proveedores/${prov.id}`, { metodo: "PATCH", cuerpo: { ...cuerpo, activo: f.activo } });
      else await api("/central/proveedores", { metodo: "POST", cuerpo });
      onGuardado();
    } catch (e) { setMsg((e as Error).message); } finally { setGuardando(false); }
  };
  return (
    <div className="fondo-modal" onMouseDown={onCerrar}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
        <h2 style={{ marginTop: 0 }}>{prov ? "Editar proveedor" : "Nuevo proveedor"}</h2>
        <label className="campo"><span>Nombre o razón social</span><input autoFocus value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
        <div className="dos-col">
          <label className="campo"><span>RNC (opcional)</span><input inputMode="numeric" value={f.rnc} onChange={(e) => setF({ ...f, rnc: e.target.value })} /></label>
          <label className="campo"><span>Teléfono</span><input value={f.telefono} onChange={(e) => setF({ ...f, telefono: e.target.value })} /></label>
        </div>
        {prov && <label className="interruptor"><input type="checkbox" checked={f.activo} onChange={(e) => setF({ ...f, activo: e.target.checked })} /><span>Proveedor activo</span></label>}
        {msg && <Aviso texto={msg} />}
        <div className="acciones-modal">
          <button className="boton" onClick={onCerrar}>Cancelar</button>
          <button className="boton primario" disabled={guardando} onClick={guardar}>{guardando ? "Guardando…" : "Guardar"}</button>
        </div>
      </div>
    </div>
  );
}
