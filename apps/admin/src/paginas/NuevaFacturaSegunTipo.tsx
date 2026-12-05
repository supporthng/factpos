import { lazy, useEffect, useState } from "react";
import { api } from "../api";
import type { BaseDuplicada } from "./NuevaFactura";

/**
 * «Nueva factura» de la administración. Mueblería y electrodomésticos tiene su pantalla (NuevaFacturaMueble); todos los demás
 * tipos de negocio siguen con la de siempre (NuevaFactura), que no se modifica. Si no se puede saber el tipo, se muestra la de siempre.
 */
const NuevaFactura = lazy(() => import("./NuevaFactura").then((m) => ({ default: m.NuevaFactura })));
const NuevaFacturaMueble = lazy(() => import("./NuevaFacturaMueble").then((m) => ({ default: m.NuevaFacturaMueble })));

export function NuevaFacturaSegunTipo(props: { onCerrar: () => void; onCreada: (id: string) => void; duplicarDe?: BaseDuplicada }) {
  const [tipo, setTipo] = useState<string | null>(null);
  useEffect(() => {
    api<{ tipoNegocio: string }>("/central/empresa/tipo-negocio")
      .then((r) => setTipo(r.tipoNegocio))
      .catch(() => setTipo(""));
  }, []);
  if (tipo === null) return <div className="cargando">Cargando…</div>;
  return tipo === "MUEBLERIA" ? <NuevaFacturaMueble {...props} /> : <NuevaFactura {...props} />;
}
