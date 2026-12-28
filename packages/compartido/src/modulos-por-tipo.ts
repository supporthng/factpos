import type { TipoNegocio } from "./tipo-negocio.js";

/**
 * Qué pantallas de la administración son propias de un tipo de negocio. Una pantalla que no está aquí es de todos
 * (ventas, inventario, compras, precios, clientes, cuentas por cobrar, fiscal, reportes, configuración).
 * Cada tipo ve solo lo suyo: así la mueblería no ve «Tramería», la farmacia no ve «Entregas» y el bar no ve «Series y garantías».
 * (Las mesas, cuentas, comandas y propina de bares y restaurantes ya se activan solas por el tipo, en la caja y en el servidor.)
 */
/** Secciones que un tipo de negocio no usa (el resto de los tipos las sigue viendo): en la discoteca se consume solo en el local, sin domicilio */
export const SECCIONES_OCULTAS_POR_TIPO: Readonly<Record<string, readonly TipoNegocio[]>> = {
  delivery: ["DISCOTECA"],
};

export const SECCIONES_POR_TIPO: Readonly<Record<string, readonly TipoNegocio[]>> = {
  // Mueblería y electrodomésticos: venta a plazos, cobranza, mora y entregas
  planes: ["MUEBLERIA"],
  cobranza: ["MUEBLERIA"],
  "rutas-cobro": ["MUEBLERIA"],
  mora: ["MUEBLERIA"],
  entregas: ["MUEBLERIA"],
  apartados: ["MUEBLERIA"],
  "ordenes-compra": ["MUEBLERIA"],
  colecciones: ["MUEBLERIA"],
  // Lo que se vende con número de serie y garantía (tiendas de electrónica, celulares, electrodomésticos)
  series: ["TIENDA", "MUEBLERIA"],
  servicio: ["TIENDA", "MUEBLERIA"],
  // Farmacias: vencimientos, tramería, recetas
  farmacia: ["FARMACIA"],
  // AutoPaint: talleres de desabolladura y pintura (cada pantalla se suma aquí cuando se construye)
  "ap-vehiculos": ["AUTOPAINT"],
  "ap-recepcion": ["AUTOPAINT"],
  "ap-cotizaciones": ["AUTOPAINT"],
  "ap-ordenes": ["AUTOPAINT"],
  "ap-materiales": ["AUTOPAINT"],
  "ap-entrega": ["AUTOPAINT"],
  "ap-inicio": ["AUTOPAINT"],
  "ap-formulas": ["AUTOPAINT"],
  "ap-rentabilidad": ["AUTOPAINT"],
};

/**
 * Pantallas que un módulo enciende aunque el tipo de negocio no las traiga: la tienda de celulares (módulo CELULARES) vende a cuotas,
 * con planes de financiamiento, cobranza y mora, que de otro modo son de la mueblería; la boutique (módulo BOUTIQUE) aparta la ropa con abonos. Un tipo que ya tenía la pantalla sigue igual.
 */
export const SECCIONES_POR_MODULO: Readonly<Record<string, readonly string[]>> = {
  CELULARES: ["planes", "cobranza", "mora"],
  // La tienda de ropa aparta la prenda y la va cobrando por abonos (la mercancía queda reservada hasta completar o cancelar)
  BOUTIQUE: ["apartados"],
  // La ferretería despacha a la obra o a la casa del cliente (programación, chofer y hoja de ruta)
  FERRETERIA: ["entregas"],
};

/** ¿Esta pantalla corresponde a ese tipo de negocio (o a un módulo que la enciende)? Con el tipo todavía desconocido (cargando o sin conexión) no se esconde nada. */
export const seccionDisponible = (id: string, tipo: string | null | undefined, modulos?: readonly string[] | null): boolean => {
  if (tipo && (SECCIONES_OCULTAS_POR_TIPO[id] as readonly string[] | undefined)?.includes(tipo)) return false;
  const solo = SECCIONES_POR_TIPO[id];
  if (!solo || !tipo) return true;
  if ((solo as readonly string[]).includes(tipo)) return true;
  return (modulos ?? []).some((m) => SECCIONES_POR_MODULO[m]?.includes(id));
};

/** Funciones de la ficha de producto propias de un tipo (vale de consumos: negocios de mesas; series y garantía: tiendas y mueblerías; tragos: licorerías y bares) */
export const FUNCION_PRODUCTO_POR_TIPO = {
  valeConsumos: ["RESTAURANTE", "BAR", "DISCOTECA", "COMIDA_RAPIDA"],
  seriesGarantia: ["TIENDA", "MUEBLERIA"],
  tragos: ["TIENDA", "RESTAURANTE", "BAR", "DISCOTECA"],
} as const satisfies Record<string, readonly TipoNegocio[]>;

export const funcionProductoDisponible = (f: keyof typeof FUNCION_PRODUCTO_POR_TIPO, tipo: string | null | undefined): boolean =>
  !tipo || (FUNCION_PRODUCTO_POR_TIPO[f] as readonly string[]).includes(tipo);
