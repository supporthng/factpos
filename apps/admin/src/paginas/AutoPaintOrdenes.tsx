import { useState } from "react";
import { api } from "../api";
import { Aviso, Encabezado, useDatos } from "../ui";

/**
 * AutoPaint · Tablero de producción: una columna por etapa (pendientes, desabolladura, preparación, pintura, terminación, listos) con las órdenes abiertas.
 * Cada tarjeta se mueve de etapa con las flechas; las atrasadas (pasó la fecha prometida) salen en rojo. Se filtra por responsable o por atrasadas.
 */
interface Orden { id: string; numero: string; etapa: string; prioridad: string; responsable: string | null; trabajo: string | null; fechaPrometida: string | null; total: string; placa: string; marca: string; modelo: string; atrasada: boolean }
interface Datos { etapas: string[]; ordenes: Orden[] }

const ETAPA: Record<string, string> = { PENDIENTE: "Pendientes", DESABOLLADURA: "Desabolladura", PREPARACION: "Preparación", PINTURA: "Pintura", TERMINACION: "Terminación", LISTO: "Listos" };
const PRIORIDAD: Record<string, string> = { ALTA: "Alta", MEDIA: "Media", BAJA: "Baja" };
const corta = (s: string) => s.split("-").reverse().slice(0, 2).join("/");
const codigo = (n: string) => `OT-${n.padStart(4, "0")}`;

export function AutoPaintOrdenes() {
  const [resp, setResp] = useState("");
  const [atrasadas, setAtrasadas] = useState(false);
  const params = new URLSearchParams({ ...(resp ? { responsable: resp } : {}), ...(atrasadas ? { atrasadas: "1" } : {}) }).toString();
  const { datos, error, recargar } = useDatos<Datos>(`/central/autopaint/ordenes${params ? `?${params}` : ""}`, [params]);
  const todos = useDatos<Datos>("/central/autopaint/ordenes");
  const [msg, setMsg] = useState("");
  const responsables = [...new Set((todos.datos?.ordenes ?? []).map((o) => o.responsable).filter((x): x is string => !!x))].sort();
  const etapas = datos?.etapas ?? Object.keys(ETAPA);
  const mover = async (o: Orden, delta: number) => {
    const i = etapas.indexOf(o.etapa) + delta;
    if (i < 0 || i >= etapas.length) return;
    setMsg("");
    try { await api(`/central/autopaint/ordenes/${o.id}`, { metodo: "PATCH", cuerpo: { etapa: etapas[i] } }); recargar(); todos.recargar(); }
    catch (e) { setMsg((e as Error).message); }
  };
  return (
    <>
      <Encabezado titulo="Tablero de producción" descripcion="Las órdenes abiertas por etapa. Muévalas con las flechas cuando avance el trabajo." />
      <div className="fila-acciones" style={{ marginBottom: 12 }}>
        <select value={resp} onChange={(e) => setResp(e.target.value)}>
          <option value="">Todos los responsables</option>
          {responsables.map((r) => <option key={r}>{r}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={atrasadas} onChange={(e) => setAtrasadas(e.target.checked)} /> Solo atrasadas</label>
      </div>
      {(error || msg) && <Aviso texto={error || msg} />}
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${etapas.length}, minmax(190px, 1fr))`, gap: 10, overflowX: "auto", paddingBottom: 8 }}>
        {etapas.map((et) => {
          const col = (datos?.ordenes ?? []).filter((o) => o.etapa === et);
          return (
            <div key={et} style={{ background: "var(--fondo-suave, #f1f5f9)", borderRadius: 10, padding: 8, minHeight: 120 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600, marginBottom: 6 }}><span>{ETAPA[et] ?? et}</span><span className="suave">{col.length}</span></div>
              {col.map((o) => (
                <div key={o.id} style={{ background: "#fff", borderRadius: 8, padding: 8, marginBottom: 6, borderLeft: `4px solid ${o.atrasada ? "#dc2626" : o.prioridad === "ALTA" ? "#c2410c" : "#0f766e"}` }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}><b>{o.placa}</b><span className="suave pequeno">{PRIORIDAD[o.prioridad]}</span></div>
                  <div className="suave pequeno">{o.marca} {o.modelo} · {codigo(o.numero)}</div>
                  {o.trabajo && <div className="pequeno" style={{ margin: "4px 0" }}>{o.trabajo}</div>}
                  <div className="pequeno" style={{ display: "flex", justifyContent: "space-between", color: o.atrasada ? "#dc2626" : undefined }}>
                    <span>{o.responsable ?? "Sin asignar"}</span><span>{o.fechaPrometida ? corta(o.fechaPrometida) : ""}</span>
                  </div>
                  <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                    <button className="enlace" disabled={etapas.indexOf(et) === 0} onClick={() => mover(o, -1)} aria-label="Etapa anterior">◀</button>
                    <button className="enlace" disabled={etapas.indexOf(et) === etapas.length - 1} onClick={() => mover(o, 1)} aria-label="Etapa siguiente">▶</button>
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </>
  );
}
