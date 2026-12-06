/**
 * Escala automática de la Terminal según la pantalla.
 * El diseño base es 1536 × 864 (un monitor Full HD con Windows al 125 %, lo más común hoy). En pantallas
 * más pequeñas todo se reduce en proporción para que quepa; en las grandes crece solo un poco.
 * Cada terminal puede además elegir su tamaño: Automático, o más compacto o más grande.
 */
const BASE_ANCHO = 1536;
const BASE_ALTO = 864;
const CLAVE = "factpos.tamano";

export type Tamano = "muy-pequeno" | "pequeno" | "normal" | "grande" | "muy-grande";
export const TAMANOS: Record<Tamano, { nombre: string; factor: number }> = {
  "muy-pequeno": { nombre: "Muy compacto", factor: 0.72 },
  pequeno: { nombre: "Compacto", factor: 0.86 },
  normal: { nombre: "Automático", factor: 1 },
  grande: { nombre: "Grande", factor: 1.12 },
  "muy-grande": { nombre: "Muy grande", factor: 1.25 },
};

export function leerTamano(): Tamano {
  try { return (localStorage.getItem(CLAVE) as Tamano) || "normal"; } catch { return "normal"; }
}
export function guardarTamano(t: Tamano) {
  try { localStorage.setItem(CLAVE, t); } catch { /* sin almacenamiento */ }
  aplicarEscala();
}

/** Escala automática según la pantalla, sin el tamaño elegido por el usuario. */
function escalaAuto() {
  const bruto = Math.min(window.innerWidth / BASE_ANCHO, window.innerHeight / BASE_ALTO);
  // En pantallas grandes (Full HD, 2K) crece solo un poco: antes llenaba todo y se veía enorme
  return bruto > 1 ? 1 + (bruto - 1) * 0.3 : bruto;
}

/** Espacio mínimo (en píxeles de diseño) que necesita la caja para verse completa: por debajo, se corta el carrito y el cobro. */
const MIN_ANCHO_DISENO = 1280;
const MIN_ALTO_DISENO = 720;

/** ¿Cabe la caja completa en esta pantalla con ese tamaño? «Grande» y «Muy grande» no caben en pantallas pequeñas. */
export function tamanoCabe(t: Tamano): boolean {
  const f = TAMANOS[t].factor;
  if (f <= 1) return true;
  const e = Math.max(0.5, Math.min(2, escalaAuto() * f));
  return window.innerWidth / e >= MIN_ANCHO_DISENO && window.innerHeight / e >= MIN_ALTO_DISENO;
}

/** El tamaño elegido, o «Automático» si ese ya no cabe en esta pantalla (así una caja que lo tenía guardado no queda cortada). */
export function tamanoEfectivo(): Tamano {
  const t = leerTamano();
  return tamanoCabe(t) ? t : "normal";
}

export function aplicarEscala() {
  const escala = Math.max(0.5, Math.min(2, escalaAuto() * TAMANOS[tamanoEfectivo()].factor));
  document.documentElement.style.setProperty("--escala", escala.toFixed(3));
  // Alto y ancho reales de la ventana en píxeles de diseño (ya divididos por la escala): no dependen de cómo cada versión del
  // navegador interprete «vh» dentro de un elemento con zoom (en algunas pantallas la caja quedaba a medias y sobraba espacio abajo)
  document.documentElement.style.setProperty("--alto-ventana", (window.innerHeight / escala).toFixed(1) + "px");
  document.documentElement.style.setProperty("--ancho-ventana", (window.innerWidth / escala).toFixed(1) + "px");
  // Con «Grande» o «Muy grande» los nombres del carrito crecen solo un poco (la tercera parte): se compensa el resto del zoom
  const f = TAMANOS[tamanoEfectivo()].factor;
  document.documentElement.style.setProperty("--comp-nombres", (f > 1 ? (1 + (f - 1) * 0.35) / f : 1).toFixed(3));
}

export function iniciarEscala() {
  aplicarEscala();
  window.addEventListener("resize", aplicarEscala);
}

/** Tema de esta terminal: claro (predeterminado) u oscuro. */
export type Tema = "claro" | "oscuro";
const CLAVE_TEMA = "factpos.tema";
export function leerTema(): Tema {
  try { return localStorage.getItem(CLAVE_TEMA) === "oscuro" ? "oscuro" : "claro"; } catch { return "claro"; }
}
export function aplicarTema() {
  document.documentElement.dataset.tema = leerTema();
}
export function guardarTema(t: Tema) {
  try { localStorage.setItem(CLAVE_TEMA, t); } catch { /* sin almacenamiento */ }
  aplicarTema();
  window.dispatchEvent(new Event("factpos:tema"));
}
