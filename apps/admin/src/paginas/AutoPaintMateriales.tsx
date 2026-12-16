import { useState } from "react";
import { api, rd } from "../api";
import { Aviso, Encabezado, Kpi, SelectorProducto, SelectorSucursal, Tabla, useDatos } from "../ui";
import type { Formula } from "./AutoPaintFormulas";

/**
 * AutoPaint · Materiales de la orden: la pintura, el barniz, la lija y todo lo que se gasta en un vehículo. Cada material registrado sale del inventario
 * como consumo interno, al costo de ese momento. Aquí también se anotan la mano de obra, los repuestos y otros costos para ver cuánto se ganó.
 */
interface OrdenFila { id: string; numero: string; placa: string; marca: string; modelo: string; etapa: string }
interface Detalle {
  orden: { id: string; numero: string; placa: string; marca: string; modelo: string; ingreso: string };
  lineas: { id: string; nombre: string; sku: string; unidad: string; cantidad: string; costoUnitario: string; costo: string; fecha: string; nota: string | null }[];
  materiales: string; costos: { manoObra: string; repuestos: string; otros: string }; costo: string; beneficio: string; margen: string;
}
const decimal = (v: string) => v.replace(/[^\d.]/g, "");

export function AutoPaintMateriales() {
  const ordenes = useDatos<{ ordenes: OrdenFila[] }>("/central/autopaint/ordenes");
  const [id, setId] = useState("");
  return (
    <>
      <Encabezado titulo="Materiales de la orden" descripcion="Lo que se gasta en cada vehículo sale del inventario y cuenta para la rentabilidad." />
      {ordenes.error && <Aviso texto={ordenes.error} />}
      <label className="campo" style={{ maxWidth: 420 }}><span>Orden de trabajo</span>
        <select value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">Elegir…</option>
          {(ordenes.datos?.ordenes ?? []).map((o) => <option key={o.id} value={o.id}>OT-{o.numero.padStart(4, "0")} · {o.placa} · {o.marca} {o.modelo}</option>)}
        </select></label>
      {id && <Orden key={id} id={id} />}
    </>
  );
}

function Orden({ id }: { id: string }) {
  const { datos, error, recargar } = useDatos<Detalle>(`/central/autopaint/ordenes/${id}/materiales`);
  const [sucursalId, setSucursalId] = useState("");
  const [productoId, setProductoId] = useState("");
  const [cantidad, setCantidad] = useState("");
  const formulas = useDatos<Formula[]>("/central/autopaint/formulas");
  const [formulaId, setFormulaId] = useState("");
  const [ml, setMl] = useState("");
  const [msg, setMsg] = useState<{ t: string; tipo: "ok" | "error" } | null>(null);
  const [k, setK] = useState<{ manoObra: string; repuestos: string; otros: string } | null>(null);
  const costos = k ?? datos?.costos ?? { manoObra: "0", repuestos: "0", otros: "0" };

  const agregar = async () => {
    if (!sucursalId || !productoId || !(Number(cantidad) > 0)) { setMsg({ t: "Elija la sucursal, el material y la cantidad", tipo: "error" }); return; }
    setMsg(null);
    try { await api(`/central/autopaint/ordenes/${id}/materiales`, { metodo: "POST", cuerpo: { sucursalId, productoId, cantidad: Number(cantidad) } }); setProductoId(""); setCantidad(""); setMsg({ t: "Material registrado y descontado del inventario", tipo: "ok" }); recargar(); }
    catch (e) { setMsg({ t: (e as Error).message, tipo: "error" }); }
  };
  const preparar = async () => {
    if (!sucursalId || !formulaId || !(Number(ml) > 0)) { setMsg({ t: "Elija la sucursal, la fórmula y los mililitros a preparar", tipo: "error" }); return; }
    setMsg(null);
    try { await api(`/central/autopaint/ordenes/${id}/formula`, { metodo: "POST", cuerpo: { sucursalId, formulaId, ml: Number(ml) } }); setMl(""); setMsg({ t: "Mezcla preparada: los componentes se descontaron del inventario", tipo: "ok" }); recargar(); }
    catch (e) { setMsg({ t: (e as Error).message, tipo: "error" }); }
  };
  const guardarCostos = async () => {
    setMsg(null);
    try { await api(`/central/autopaint/ordenes/${id}/costos`, { metodo: "PUT", cuerpo: { manoObra: Number(costos.manoObra) || 0, repuestos: Number(costos.repuestos) || 0, otros: Number(costos.otros) || 0 } }); setK(null); setMsg({ t: "Costos guardados", tipo: "ok" }); recargar(); }
    catch (e) { setMsg({ t: (e as Error).message, tipo: "error" }); }
  };
  return (
    <>
      {error && <Aviso texto={error} />}
      {datos && (
        <>
          <div className="kpis">
            <Kpi titulo="Cobrado sin ITBIS" valor={rd(datos.orden.ingreso)} />
            <Kpi titulo="Materiales" valor={rd(datos.materiales)} />
            <Kpi titulo="Costo total" valor={rd(datos.costo)} />
            <Kpi titulo="Beneficio" valor={rd(datos.beneficio)} detalle={`Margen ${datos.margen} %`} tono={Number(datos.margen) < 20 ? "alerta" : "ok"} />
          </div>
          <Tabla filas={datos.lineas} clave={(l) => l.id} vacio="Todavía no se ha registrado ningún material en esta orden"
            columnas={[
              { titulo: "Material", valor: (l) => <>{l.nombre} <span className="suave">{l.sku}</span></> },
              { titulo: "Cantidad", valor: (l) => `${Number(l.cantidad)} ${l.unidad}`, der: true },
              { titulo: "Costo unitario", valor: (l) => rd(l.costoUnitario), der: true },
              { titulo: "Costo", valor: (l) => rd(l.costo), der: true },
            ]} />
          <h3>Agregar material</h3>
          <div className="dos-col" style={{ alignItems: "end" }}>
            <label className="campo"><span>Sucursal (de dónde sale)</span><SelectorSucursal valor={sucursalId} onCambio={setSucursalId} todas={false} /></label>
            <label className="campo"><span>Material</span><SelectorProducto valor={productoId} onCambio={setProductoId} placeholder="Buscar pintura, barniz, lija…" /></label>
          </div>
          <div className="fila-acciones">
            <label className="campo" style={{ width: 140 }}><span>Cantidad</span><input className="numero" inputMode="decimal" value={cantidad} onChange={(e) => setCantidad(decimal(e.target.value))} /></label>
            <button className="boton primario" onClick={agregar}>Agregar y descontar</button>
          </div>
          <h3>Preparar mezcla de color</h3>
          <div className="fila-acciones" style={{ alignItems: "end" }}>
            <label className="campo"><span>Fórmula</span>
              <select value={formulaId} onChange={(e) => setFormulaId(e.target.value)}>
                <option value="">Elegir…</option>
                {(formulas.datos ?? []).filter((f) => f.activa).map((f) => <option key={f.id} value={f.id}>{f.codigo} · {f.nombre}</option>)}
              </select></label>
            <label className="campo" style={{ width: 140 }}><span>Mililitros</span><input className="numero" inputMode="decimal" value={ml} onChange={(e) => setMl(decimal(e.target.value))} /></label>
            <button className="boton primario" onClick={preparar}>Preparar y descontar</button>
          </div>
          <p className="suave pequeno">Usa la sucursal elegida arriba. Cada componente sale del inventario en proporción a lo que se prepara; si falta alguno, no sale nada.</p>
          <h3>Otros costos de la orden</h3>
          <div className="dos-col">
            {([["manoObra", "Mano de obra"], ["repuestos", "Repuestos"], ["otros", "Otros costos"]] as const).map(([key, t]) => (
              <label key={key} className="campo"><span>{t} (RD$)</span><input className="numero" inputMode="decimal" value={costos[key]} onChange={(e) => setK({ ...costos, [key]: decimal(e.target.value) })} /></label>
            ))}
          </div>
          <button className="boton" onClick={guardarCostos}>Guardar costos</button>
          {msg && <Aviso texto={msg.t} tipo={msg.tipo} />}
        </>
      )}
    </>
  );
}
