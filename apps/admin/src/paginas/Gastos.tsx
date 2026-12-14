import { useState } from "react";
import { api, hoy, puede, rd } from "../api";
import { Aviso, Encabezado, Kpi, Tabla, useDatos } from "../ui";

/** Gastos del negocio: lo que ya se pagó (alquiler, luz, sueldos…). No son cuentas por pagar. */
interface Gasto { id: string; fecha: string; concepto: string; categoria: string; formaPago: string; monto: string; nota: string | null }
interface Datos { categorias: string[]; formasPago: string[]; total: string; gastos: Gasto[] }
const FORMA: Record<string, string> = { EFECTIVO: "Efectivo", TRANSFERENCIA: "Transferencia", TARJETA: "Tarjeta", CHEQUE: "Cheque" };

export function Gastos() {
  const [mes, setMes] = useState(hoy().slice(0, 7));
  const [nuevo, setNuevo] = useState(false);
  const edita = puede("admin.cierres");
  const { datos, error, recargar } = useDatos<Datos>(`/central/gastos?mes=${mes}`, [mes]);
  const anular = async (g: Gasto) => {
    if (!window.confirm(`¿Anular el gasto «${g.concepto}»?`)) return;
    try { await api(`/central/gastos/${g.id}`, { metodo: "DELETE" }); recargar(); } catch { /* el aviso lo muestra la recarga */ }
  };
  return (
    <>
      <Encabezado titulo="Gastos" descripcion="Lo que el negocio ya pagó: alquiler, luz, sueldos y otros. No son cuentas por pagar.">
        {edita && <button className="boton primario" onClick={() => setNuevo(true)}>Nuevo gasto</button>}
      </Encabezado>
      <div className="fila-acciones" style={{ marginBottom: 12 }}>
        <input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
      </div>
      {error && <Aviso texto={error} />}
      <div className="kpis"><Kpi titulo="Gastos del mes" valor={rd(datos?.total ?? 0)} /></div>
      <Tabla
        filas={datos?.gastos ?? []}
        clave={(g) => g.id}
        vacio="No hay gastos en este mes"
        columnas={[
          { titulo: "Fecha", valor: (g) => new Date(g.fecha.slice(0, 10) + "T12:00:00").toLocaleDateString("es-DO") },
          { titulo: "Concepto", valor: (g) => <>{g.concepto}{g.nota ? <span className="suave"> · {g.nota}</span> : null}</> },
          { titulo: "Categoría", valor: (g) => g.categoria },
          { titulo: "Pagado con", valor: (g) => FORMA[g.formaPago] ?? g.formaPago },
          { titulo: "Monto", valor: (g) => rd(g.monto), der: true },
          ...(edita ? [{ titulo: "", valor: (g: Gasto) => <button className="enlace" onClick={() => anular(g)}>Anular</button> }] : []),
        ]}
      />
      <p className="suave pequeno">Los retiros y gastos hechos desde la gaveta de la caja se ven en «Retiros y gastos de caja» y entran en el cuadre del turno.</p>
      {nuevo && datos && <FormGasto categorias={datos.categorias} formas={datos.formasPago} onCerrar={() => setNuevo(false)} onGuardado={() => { setNuevo(false); recargar(); }} />}
    </>
  );
}

function FormGasto({ categorias, formas, onCerrar, onGuardado }: { categorias: string[]; formas: string[]; onCerrar: () => void; onGuardado: () => void }) {
  const [f, setF] = useState({ concepto: "", fecha: hoy(), monto: "", categoria: categorias[0] ?? "Otros", formaPago: formas[0] ?? "EFECTIVO", nota: "" });
  const [msg, setMsg] = useState("");
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    const monto = Number(f.monto.replace(/,/g, ""));
    if (!(monto > 0)) { setMsg("Escriba el monto"); return; }
    setGuardando(true); setMsg("");
    try {
      await api("/central/gastos", { metodo: "POST", cuerpo: { fecha: f.fecha, concepto: f.concepto, categoria: f.categoria, formaPago: f.formaPago, monto, nota: f.nota.trim() || null } });
      onGuardado();
    } catch (e) { setMsg((e as Error).message); } finally { setGuardando(false); }
  };
  return (
    <div className="fondo-modal" onMouseDown={onCerrar}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
        <h2 style={{ marginTop: 0 }}>Nuevo gasto</h2>
        <label className="campo"><span>Concepto</span><input autoFocus value={f.concepto} placeholder="Ej.: Alquiler del local" onChange={(e) => setF({ ...f, concepto: e.target.value })} /></label>
        <div className="dos-col">
          <label className="campo"><span>Fecha</span><input type="date" value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
          <label className="campo"><span>Monto (RD$)</span><input className="numero" inputMode="decimal" value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} /></label>
        </div>
        <div className="dos-col">
          <label className="campo"><span>Categoría</span>
            <select value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value })}>{categorias.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="campo"><span>Pagado con</span>
            <select value={f.formaPago} onChange={(e) => setF({ ...f, formaPago: e.target.value })}>{formas.map((c) => <option key={c} value={c}>{FORMA[c] ?? c}</option>)}</select></label>
        </div>
        <label className="campo"><span>Nota (opcional)</span><input value={f.nota} onChange={(e) => setF({ ...f, nota: e.target.value })} /></label>
        {msg && <Aviso texto={msg} />}
        <div className="acciones-modal">
          <button className="boton" onClick={onCerrar}>Cancelar</button>
          <button className="boton primario" disabled={guardando} onClick={guardar}>{guardando ? "Guardando…" : "Guardar"}</button>
        </div>
      </div>
    </div>
  );
}
