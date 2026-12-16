/**
 * Taller de pintura y desabolladura (módulo TALLER · edición FactPOS Autopaint).
 * La orden pasa por etapas; las de trabajo (desabolladura → pulido) se pueden saltar según lo que lleve el vehículo.
 */
export const ETAPAS_TALLER = [
  { id: "RECIBIDO", nombre: "Recibido" },
  { id: "COTIZADO", nombre: "Cotizado" },
  { id: "APROBADO", nombre: "Aprobado" },
  { id: "DESABOLLADURA", nombre: "Desabolladura" },
  { id: "PREPARACION", nombre: "Preparación" },
  { id: "PINTURA", nombre: "Pintura" },
  { id: "PULIDO", nombre: "Pulido" },
  { id: "LISTO", nombre: "Listo para entregar" },
  { id: "ENTREGADO", nombre: "Entregado" },
  { id: "CANCELADO", nombre: "Cancelado" },
] as const;
export type EtapaTaller = (typeof ETAPAS_TALLER)[number]["id"];
export const nombreEtapa = (id: string) => ETAPAS_TALLER.find((e) => e.id === id)?.nombre ?? id;

/** Etapas en que el vehículo está en manos del taller trabajándose (de aprobado a pulido) */
export const ETAPAS_TRABAJO: readonly EtapaTaller[] = ["APROBADO", "DESABOLLADURA", "PREPARACION", "PINTURA", "PULIDO"];

/** Trabajos con que arranca un taller (cada uno se vuelve un servicio del catálogo). */
export const TRABAJOS_BASICOS_TALLER = [
  { nombre: "Desabolladura", clase: "TRABAJO" },
  { nombre: "Pintura", clase: "TRABAJO" },
  { nombre: "Pulido y brillo", clase: "TRABAJO" },
  { nombre: "Cambio de pieza", clase: "TRABAJO" },
  { nombre: "Mano de obra", clase: "TRABAJO" },
  { nombre: "Deducible de seguro", clase: "DEDUCIBLE" },
] as const;

/** Piezas frecuentes de la carrocería, para cotizar rápido (se puede escribir cualquier otra). */
export const PIEZAS_TALLER = [
  "Bonete", "Bumper delantero", "Bumper trasero", "Guardalodo delantero izquierdo", "Guardalodo delantero derecho",
  "Guardalodo trasero izquierdo", "Guardalodo trasero derecho", "Puerta delantera izquierda", "Puerta delantera derecha",
  "Puerta trasera izquierda", "Puerta trasera derecha", "Baúl", "Techo", "Estribo izquierdo", "Estribo derecho",
  "Retrovisor izquierdo", "Retrovisor derecho", "Pintura completa",
] as const;

/** ¿Se puede pasar de una etapa a otra? */
export function puedePasarEtapa(desde: string, hacia: string): boolean {
  if (desde === hacia || desde === "ENTREGADO" || desde === "CANCELADO") return false;
  if (hacia === "CANCELADO") return true;
  if (hacia === "COTIZADO") return desde === "RECIBIDO" || desde === "COTIZADO";
  if (hacia === "APROBADO") return desde === "COTIZADO";
  // Etapas de trabajo y «listo»: hacia adelante o atrás, solo después de aprobado
  const trabajo = ["APROBADO", "DESABOLLADURA", "PREPARACION", "PINTURA", "PULIDO", "LISTO"];
  return trabajo.includes(desde) && trabajo.includes(hacia) && hacia !== "APROBADO";
}

/**
 * Reparte lo que paga la aseguradora entre las partidas: el total de la orden menos el deducible, en proporción al precio de
 * cada partida y en centavos exactos (lo que sobra por redondeo va a la partida más cara). Devuelve el monto de cada partida.
 */
export function repartirSeguro(precios: readonly number[], deducible: number): number[] {
  const cent = precios.map((p) => Math.round(p * 100));
  const total = cent.reduce((a, b) => a + b, 0);
  const cubre = Math.max(0, total - Math.round(deducible * 100));
  if (!total) return precios.map(() => 0);
  const partes = cent.map((c) => Math.floor((c * cubre) / total));
  const resto = cubre - partes.reduce((a, b) => a + b, 0);
  const mayor = cent.indexOf(Math.max(...cent));
  partes[mayor] += resto;
  return partes.map((c) => c / 100);
}
