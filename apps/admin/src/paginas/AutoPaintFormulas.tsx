import { useState } from "react";
import { api } from "../api";
import { Aviso, Encabezado, SelectorProducto, Tabla, useDatos } from "../ui";

/**
 * AutoPaint · Fórmulas de color: cada color con su mezcla base (por defecto 1,000 ml) y los productos del inventario que la componen.
 * Las cantidades van en la unidad del producto (si la pintura se lleva en galones, la fórmula también). Al preparar una mezcla para una orden
 * se gasta cada componente en proporción (se hace desde «Materiales de la orden»).
 */
export interface Formula { id: string; codigo: string; nombre: string; baseMl: string; activa: boolean; componentes: { productoId: string; producto: string; sku: string; unidad: string; cantidad: string }[] }
const decimal = (v: string) => v.replace(/[^\d.]/g, "");

export function AutoPaintFormulas() {
  const { datos, error, recargar } = useDatos<Formula[]>("/central/autopaint/formulas");
  const [nueva, setNueva] = useState(false);
  const alternar = async (f: Formula) => { try { await api(`/central/autopaint/formulas/${f.id}`, { metodo: "PATCH", cuerpo: { activa: !f.activa } }); recargar(); } catch { /* el aviso lo muestra la recarga */ } };
  return (
    <>
      <Encabezado titulo="Fórmulas de color" descripcion="La mezcla de cada color, para gastar los materiales exactos al preparar.">
        <button className="boton primario" onClick={() => setNueva(true)}>Nueva fórmula</button>
      </Encabezado>
      {error && <Aviso texto={error} />}
      <Tabla tarjetas filas={datos ?? []} clave={(f) => f.id} vacio="Todavía no hay fórmulas de color"
        columnas={[
          { titulo: "Código", valor: (f) => <b>{f.codigo}</b> },
          { titulo: "Color", valor: (f) => f.nombre },
          { titulo: "Mezcla base", valor: (f) => `${Number(f.baseMl).toLocaleString("es-DO")} ml`, der: true },
          { titulo: "Componentes", valor: (f) => f.componentes.map((c) => `${c.producto} ${Number(c.cantidad)} ${c.unidad}`).join(" · ") },
          { titulo: "", valor: (f) => <button className="enlace" onClick={() => alternar(f)}>{f.activa ? "Desactivar" : "Activar"}</button> },
        ]} />
      {nueva && <FormFormula onCerrar={() => setNueva(false)} onGuardada={() => { setNueva(false); recargar(); }} />}
    </>
  );
}

function FormFormula({ onCerrar, onGuardada }: { onCerrar: () => void; onGuardada: () => void }) {
  const [codigo, setCodigo] = useState("");
  const [nombre, setNombre] = useState("");
  const [baseMl, setBaseMl] = useState("1000");
  const [comp, setComp] = useState<{ productoId: string; cantidad: string }[]>([{ productoId: "", cantidad: "" }]);
  const [msg, setMsg] = useState("");
  const guardar = async () => {
    const validos = comp.filter((c) => c.productoId && Number(c.cantidad) > 0);
    if (!codigo.trim() || nombre.trim().length < 2) { setMsg("Escriba el código y el nombre del color"); return; }
    if (!validos.length) { setMsg("Agregue al menos un componente con su cantidad"); return; }
    try { await api("/central/autopaint/formulas", { metodo: "POST", cuerpo: { codigo: codigo.trim(), nombre: nombre.trim(), baseMl: Number(baseMl) || 1000, componentes: validos.map((c) => ({ productoId: c.productoId, cantidad: Number(c.cantidad) })) } }); onGuardada(); }
    catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div className="fondo-modal" onMouseDown={onCerrar}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: 600, width: "100%", maxHeight: "92vh", overflow: "auto" }}>
        <h2 style={{ marginTop: 0 }}>Nueva fórmula de color</h2>
        <div className="dos-col">
          <label className="campo"><span>Código del fabricante</span><input autoFocus value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="070" /></label>
          <label className="campo"><span>Color</span><input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Blanco perla" /></label>
        </div>
        <label className="campo" style={{ maxWidth: 220 }}><span>Mezcla base (ml)</span><input className="numero" inputMode="decimal" value={baseMl} onChange={(e) => setBaseMl(decimal(e.target.value))} /></label>
        <h3>Componentes de la mezcla base</h3>
        {comp.map((c, i) => (
          <div key={i} className="dos-col" style={{ alignItems: "end" }}>
            <label className="campo"><span>Producto</span><SelectorProducto valor={c.productoId} onCambio={(id) => setComp(comp.map((x, j) => (j === i ? { ...x, productoId: id } : x)))} placeholder="Base, pigmento, diluyente…" /></label>
            <div style={{ display: "flex", gap: 6, alignItems: "end" }}>
              <label className="campo" style={{ flex: 1 }}><span>Cantidad (en la unidad del producto)</span>
                <input className="numero" inputMode="decimal" value={c.cantidad} onChange={(e) => setComp(comp.map((x, j) => (j === i ? { ...x, cantidad: decimal(e.target.value) } : x)))} /></label>
              {comp.length > 1 && <button className="enlace" onClick={() => setComp(comp.filter((_, j) => j !== i))} aria-label="Quitar">✕</button>}
            </div>
          </div>
        ))}
        <button className="boton" onClick={() => setComp([...comp, { productoId: "", cantidad: "" }])}>+ Agregar componente</button>
        {msg && <Aviso texto={msg} />}
        <div className="acciones-modal"><button className="boton" onClick={onCerrar}>Cancelar</button><button className="boton primario" onClick={guardar}>Guardar fórmula</button></div>
      </div>
    </div>
  );
}
