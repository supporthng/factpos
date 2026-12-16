import { useState } from "react";
import { hoy, rd } from "../api";
import { Aviso, Encabezado, Kpi, Tabla, useDatos } from "../ui";

/**
 * AutoPaint · Rentabilidad por vehículo: compara lo cobrado sin ITBIS con lo que de verdad costó (materiales, mano de obra, repuestos y otros).
 * Las órdenes con menos de 20 % de margen salen en rojo: ahí se perdió dinero en materiales, mano de obra o retrabajos.
 */
interface Fila { id: string; numero: string; etapa: string; placa: string; marca: string; modelo: string; trabajo: string | null; ingreso: string; materiales: string; manoObra: string; repuestos: string; otros: string; costo: string; beneficio: string; margen: string }
interface Datos { ordenes: Fila[]; total: { ingreso: string; costo: string; beneficio: string; margen: string } }
export const MARGEN_MINIMO = 20;

export function AutoPaintRentabilidad() {
  const [mes, setMes] = useState(hoy().slice(0, 7));
  const { datos, error } = useDatos<Datos>(`/central/autopaint/rentabilidad?mes=${mes}`, [mes]);
  return (
    <>
      <Encabezado titulo="Rentabilidad por vehículo" descripcion="Lo cobrado sin ITBIS contra lo que de verdad costó cada orden." />
      <div className="fila-acciones" style={{ marginBottom: 12 }}><input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} /></div>
      {error && <Aviso texto={error} />}
      {datos && (
        <div className="kpis">
          <Kpi titulo="Ingreso (sin ITBIS)" valor={rd(datos.total.ingreso)} />
          <Kpi titulo="Costo total" valor={rd(datos.total.costo)} />
          <Kpi titulo="Beneficio estimado" valor={rd(datos.total.beneficio)} />
          <Kpi titulo="Margen" valor={`${datos.total.margen} %`} tono={Number(datos.total.margen) < MARGEN_MINIMO ? "alerta" : "ok"} />
        </div>
      )}
      <Tabla tarjetas filas={datos?.ordenes ?? []} clave={(o) => o.id} vacio="No hay órdenes en este mes"
        columnas={[
          { titulo: "Orden", valor: (o) => `OT-${o.numero.padStart(4, "0")}` },
          { titulo: "Vehículo", valor: (o) => `${o.placa} · ${o.marca} ${o.modelo}` },
          { titulo: "Ingreso", valor: (o) => rd(o.ingreso), der: true },
          { titulo: "Materiales", valor: (o) => rd(o.materiales), der: true },
          { titulo: "Costo", valor: (o) => rd(o.costo), der: true },
          { titulo: "Beneficio", valor: (o) => rd(o.beneficio), der: true },
          { titulo: "Margen", valor: (o) => <b style={{ color: Number(o.margen) < MARGEN_MINIMO ? "#dc2626" : "#0f766e" }}>{o.margen} %</b>, der: true },
        ]} />
      <p className="suave pequeno">Los costos de mano de obra, repuestos y otros se anotan en «Materiales de la orden».</p>
    </>
  );
}
