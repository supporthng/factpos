import { rd } from "../api";
import { Aviso, Encabezado, Kpi, Tabla, useDatos } from "../ui";

/** AutoPaint · Inicio: el taller de un vistazo. Las órdenes atrasadas salen primero porque son las que hay que mover hoy. */
interface Resumen {
  enTaller: number; listos: number; atrasados: number; porCobrar: string; listosSinFactura: number; entranHoy: number; ingresosMes: string; entregadasMes: number;
  etapas: { etapa: string; n: number }[];
  alertas: { id: string; numero: string; placa: string; marca: string; modelo: string; fechaPrometida: string; diasAtraso: number }[];
}
const ETAPAS: [string, string][] = [["PENDIENTE", "Pendientes"], ["DESABOLLADURA", "Desabolladura"], ["PREPARACION", "Preparación"], ["PINTURA", "Pintura"], ["TERMINACION", "Terminación"], ["LISTO", "Listos"]];

export function AutoPaintInicio() {
  const { datos: r, error } = useDatos<Resumen>("/central/autopaint/resumen");
  const max = Math.max(1, ...(r?.etapas ?? []).map((e) => e.n));
  const n = (et: string) => r?.etapas.find((e) => e.etapa === et)?.n ?? 0;
  return (
    <>
      <Encabezado titulo="Inicio · AutoPaint" descripcion="El taller de un vistazo." />
      {error && <Aviso texto={error} />}
      {r && (
        <>
          <div className="kpis">
            <Kpi titulo="Vehículos en el taller" valor={String(r.enTaller)} detalle={`${r.entranHoy} ${r.entranHoy === 1 ? "entra" : "entran"} hoy`} />
            <Kpi titulo="Listos para entregar" valor={String(r.listos)} detalle={r.listos ? "Avisar al cliente" : undefined} tono={r.listos ? "ok" : undefined} />
            <Kpi titulo="Atrasados" valor={String(r.atrasados)} detalle="Pasaron la fecha prometida" tono={r.atrasados ? "alerta" : undefined} />
            <Kpi titulo="Facturado en el mes" valor={rd(r.ingresosMes)} detalle={`${r.entregadasMes} ${r.entregadasMes === 1 ? "entrega" : "entregas"} · sin ITBIS`} />
            <Kpi titulo="Por cobrar" valor={rd(r.porCobrar)} detalle={`${r.listosSinFactura} ${r.listosSinFactura === 1 ? "orden lista" : "órdenes listas"} sin factura`} />
          </div>
          <h3>Órdenes por etapa</h3>
          {ETAPAS.map(([k, t]) => (
            <div key={k} style={{ display: "flex", alignItems: "center", gap: 10, margin: "4px 0" }}>
              <span style={{ width: 130 }}>{t}</span>
              <div style={{ flex: 1, background: "#e2e8f0", borderRadius: 6, height: 14 }}><div style={{ width: `${(n(k) / max) * 100}%`, background: "#0f766e", height: 14, borderRadius: 6 }} /></div>
              <b style={{ width: 24, textAlign: "right" }}>{n(k)}</b>
            </div>
          ))}
          <h3>Alertas de entrega</h3>
          <Tabla filas={r.alertas} clave={(a) => a.id} vacio="No hay órdenes atrasadas ni que venzan hoy"
            columnas={[
              { titulo: "Orden", valor: (a) => `OT-${a.numero.padStart(4, "0")}` },
              { titulo: "Vehículo", valor: (a) => `${a.placa} · ${a.marca} ${a.modelo}` },
              { titulo: "Prometida", valor: (a) => a.fechaPrometida.split("-").reverse().join("/") },
              { titulo: "Atraso", valor: (a) => <b style={{ color: a.diasAtraso > 0 ? "#dc2626" : "#c2410c" }}>{a.diasAtraso > 0 ? `${a.diasAtraso} ${a.diasAtraso === 1 ? "día" : "días"}` : "Vence hoy"}</b> },
            ]} />
        </>
      )}
    </>
  );
}
