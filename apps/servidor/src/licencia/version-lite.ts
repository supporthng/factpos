/**
 * FactPOS Lite es una VERSIÓN del programa (la que instala «FactPOS-MonoCaja-Setup.exe»), no un plan de la licencia:
 * el instalador deja FACTPOS_VERSION=LITE en el .env y con eso ya es Lite, con o sin licencia.
 * Lite es para negocios pequeños: las funciones básicas de cada rubro, una sola sucursal y una sola caja.
 */
export const esVersionLiteInstalada = () => (process.env.FACTPOS_VERSION ?? "").trim().toUpperCase() === "LITE";

/** Lite: una sola sucursal y una sola caja de venta. */
export const LITE_SUCURSALES = 1;
export const LITE_CAJAS = 1;
