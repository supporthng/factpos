import { useState } from "react";
import { Modal } from "./Venta";

/** Serie o IMEI como la guarda el servidor: sin espacios y en mayúsculas */
const normalizar = (v: string) => v.trim().toUpperCase().replace(/\s+/g, "");

/**
 * IMEI o números de serie de un equipo que se vende en una tienda de celulares: uno por unidad, uno por línea.
 * Avisa si falta alguno, si está repetido o si ya está en esta venta; el servidor revisa además que no esté vendido.
 */
export function SeriesEquipo({ nombre, cantidad, enVenta, onAceptar, onCerrar }: {
  nombre: string; cantidad: number; enVenta: string[]; onAceptar: (series: string[]) => void; onCerrar: () => void;
}) {
  const [texto, setTexto] = useState("");
  const series = texto.split(/\r?\n/).map(normalizar).filter(Boolean);
  const repetida = series.find((s, i) => series.indexOf(s) !== i);
  const yaEnVenta = series.find((s) => enVenta.includes(s));
  const corta = series.find((s) => s.length < 3 || s.length > 40);
  const error = repetida ? `El IMEI ${repetida} está repetido` : yaEnVenta ? `El IMEI ${yaEnVenta} ya está en esta venta` : corta ? `«${corta}» no es válido (3 a 40 caracteres)` : "";
  const completo = series.length === cantidad && !error;
  return (
    <Modal titulo="IMEI del equipo" onCerrar={onCerrar}>
      <p className="suave">{nombre} · {cantidad === 1 ? "escanee o escriba el IMEI" : `escriba ${cantidad} IMEI, uno por línea`}</p>
      <form onSubmit={(e) => { e.preventDefault(); if (completo) onAceptar(series); }}>
        <label className="campo"><span>{cantidad === 1 ? "IMEI o serie" : `IMEI o series (${series.length} de ${cantidad})`}</span>
          {cantidad === 1
            ? <input className="entrada-grande" autoFocus value={texto} autoCapitalize="characters" onChange={(e) => setTexto(e.target.value)} />
            : <textarea className="entrada-grande" autoFocus rows={Math.min(8, cantidad + 1)} value={texto} onChange={(e) => setTexto(e.target.value)} />}
        </label>
        {error && <p className="error">{error}</p>}
        {!error && series.length > cantidad && <p className="error">Sobran IMEI: la venta lleva {cantidad}</p>}
        <button className="boton primario ancho" disabled={!completo}>Agregar a la venta</button>
      </form>
    </Modal>
  );
}
