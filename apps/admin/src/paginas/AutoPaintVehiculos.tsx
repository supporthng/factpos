import { useState } from "react";
import { Aviso, Encabezado, Tabla, useDatos } from "../ui";

/** AutoPaint · Vehículos: todos los que han pasado por el taller, con sus datos y su historial de visitas. Se buscan por placa, chasis, marca, modelo o propietario. */
interface Vehiculo { id: string; placa: string; chasis: string | null; marca: string; modelo: string; anio: number | null; color: string | null; propietario: string | null; documento: string | null; telefono: string | null; visitas: number; ultimaVisita: string | null }
interface Ficha extends Omit<Vehiculo, "visitas" | "ultimaVisita"> { historial: { id: string; numero: string; estado: string; fecha: string; kilometraje: number | null; fechaPrometida: string | null; danos: number }[] }

const ESTADO: Record<string, string> = { BORRADOR: "Borrador", RECIBIDA: "Recibida", CANCELADA: "Cancelada" };
export const fechaDO = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo", day: "2-digit", month: "2-digit", year: "numeric" }) : "—");
export const descripcionVehiculo = (v: { marca: string; modelo: string; anio: number | null; color?: string | null }) => `${v.marca} ${v.modelo}${v.anio ? ` ${v.anio}` : ""}${v.color ? ` · ${v.color}` : ""}`;

export function AutoPaintVehiculos() {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const { datos, error } = useDatos<Vehiculo[]>(`/central/autopaint/vehiculos${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`, [q]);
  return (
    <>
      <Encabezado titulo="Vehículos" descripcion="Los vehículos que han pasado por el taller y su historial de visitas." />
      <div className="fila-acciones" style={{ marginBottom: 12 }}>
        <input autoFocus style={{ minWidth: 280 }} placeholder="Buscar por placa, chasis, marca, modelo o propietario" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error && <Aviso texto={error} />}
      <Tabla
        tarjetas
        filas={datos ?? []}
        clave={(v) => v.id}
        vacio={q.trim() ? "Ningún vehículo coincide con la búsqueda" : "Todavía no hay vehículos. Se crean al recibir el primero en «Recepción de vehículos»."}
        columnas={[
          { titulo: "Placa", valor: (v) => <button className="enlace" onClick={() => setSel(v.id)}><b>{v.placa}</b></button> },
          { titulo: "Vehículo", valor: (v) => descripcionVehiculo(v) },
          { titulo: "Propietario", valor: (v) => v.propietario ?? "—" },
          { titulo: "Visitas", valor: (v) => v.visitas, der: true },
          { titulo: "Última visita", valor: (v) => fechaDO(v.ultimaVisita) },
        ]}
      />
      {sel && <FichaVehiculo id={sel} onCerrar={() => setSel(null)} />}
    </>
  );
}

function FichaVehiculo({ id, onCerrar }: { id: string; onCerrar: () => void }) {
  const { datos: v, error } = useDatos<Ficha>(`/central/autopaint/vehiculos/${id}`);
  return (
    <div className="fondo-modal" onMouseDown={onCerrar}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
        {error && <Aviso texto={error} />}
        {v && (
          <>
            <h2 style={{ marginTop: 0 }}>{v.placa}</h2>
            <p className="suave" style={{ marginTop: -8 }}>{descripcionVehiculo(v)}</p>
            <div className="dos-col">
              <div className="dato"><span className="suave pequeno">Chasis (VIN)</span><div>{v.chasis ?? "—"}</div></div>
              <div className="dato"><span className="suave pequeno">Propietario</span><div>{v.propietario ?? "—"}</div></div>
              <div className="dato"><span className="suave pequeno">Cédula / RNC</span><div>{v.documento ?? "—"}</div></div>
              <div className="dato"><span className="suave pequeno">Teléfono</span><div>{v.telefono ?? "—"}</div></div>
            </div>
            <h3>Historial en el taller</h3>
            <Tabla
              filas={v.historial}
              clave={(h) => h.id}
              vacio="Sin visitas todavía"
              columnas={[
                { titulo: "Fecha", valor: (h) => fechaDO(h.fecha) },
                { titulo: "Recepción", valor: (h) => `REC-${h.numero.padStart(4, "0")}` },
                { titulo: "Daños", valor: (h) => h.danos, der: true },
                { titulo: "Estado", valor: (h) => ESTADO[h.estado] ?? h.estado },
              ]}
            />
            <div className="acciones-modal"><button className="boton" onClick={onCerrar}>Cerrar</button></div>
          </>
        )}
      </div>
    </div>
  );
}
