/**
 * Módulos de una empresa. El tipo de negocio trae los suyos por defecto (los de mesas traen MESAS) y la empresa puede
 * encender otros: un autolavado con cafetería enciende MESAS (cuentas abiertas, comandas, barra y cocina); un bar que
 * también lava vehículos enciende LAVADO; una peluquería, barbería, salón de uñas o spa enciende SALON (servicios con estilista, citas y turnos); una gomera enciende GOMERA (neumáticos con medida, DOT y ubicación) junto con LAVADO, que ahí son los servicios de taller. COBROS enciende la Caja v2 (aplicación aparte que solo cobra las ventas enviadas a la caja: vendedores, recepción, taller, delivery). CELULARES es para tiendas de celulares y electrónica: enciende los planes de financiamiento, la cobranza y la mora (venta a cuotas) junto con las series (IMEI) y el servicio técnico que ya tiene la tienda. FERRETERIA es para ferreterías y materiales de construcción: enciende las entregas (programar el despacho a la obra o a la casa del cliente, con chofer y hoja de ruta). Sin extras, todo funciona como siempre.
 LAVANDERIA es para lavanderías y tintorerías (ropa por prenda o por libra): recibe la ropa con un ticket numerado, la pasa por recibido, en proceso y listo, avisa al cliente por WhatsApp y la cobra al entregar. Es aparte del lavado de vehículos (LAVADO).
 NOCTURNO es para discotecas y bares nocturnos: puerta con aforo y entradas, botellas guardadas y reservas de mesa con depósito. Se suma a MESAS. */
export const MODULOS_EMPRESA = ["MESAS", "LAVADO", "SALON", "GOMERA", "BOUTIQUE", "COBROS", "CELULARES", "FERRETERIA", "LAVANDERIA", "NOCTURNO"] as const;
export type ModuloEmpresa = (typeof MODULOS_EMPRESA)[number];

const DEL_TIPO: Readonly<Record<string, readonly ModuloEmpresa[]>> = {
  RESTAURANTE: ["MESAS"],
  BAR: ["MESAS"],
  DISCOTECA: ["MESAS"],
  COMIDA_RAPIDA: ["MESAS"],
};

/** Los módulos activos de la empresa: los de su tipo más los que encendió. Ignora lo desconocido. */
export const modulosDeEmpresa = (tipo: string | null | undefined, extras?: readonly string[] | null): ModuloEmpresa[] => {
  const activos = new Set<ModuloEmpresa>(tipo ? DEL_TIPO[tipo] ?? [] : []);
  for (const m of extras ?? []) if ((MODULOS_EMPRESA as readonly string[]).includes(m)) activos.add(m as ModuloEmpresa);
  return [...activos];
};

export const tieneModulo = (modulo: ModuloEmpresa, tipo: string | null | undefined, extras?: readonly string[] | null) =>
  modulosDeEmpresa(tipo, extras).includes(modulo);

/** ¿Usa cuentas abiertas, salón, comandas y propina? (restaurante, bar, discoteca, comida rápida, o cualquiera con el módulo MESAS) */
export const tieneMesas = (tipo: string | null | undefined, extras?: readonly string[] | null) => tieneModulo("MESAS", tipo, extras);

/** Tamaños de vehículo del módulo LAVADO: el precio de cada servicio depende del tamaño. */
export const TAMANOS_VEHICULO = [
  { id: "BICICLETA", nombre: "Bicicleta" },
  { id: "MOTO", nombre: "Motor" },
  { id: "CARRO", nombre: "Carro" },
  { id: "JEEPETA", nombre: "Jeepeta" },
  { id: "CAMIONETA", nombre: "Camioneta" },
  { id: "CAMION", nombre: "Camión o guagua" },
] as const;
export type TamanoVehiculo = (typeof TAMANOS_VEHICULO)[number]["id"];

/** Variantes de precio de un servicio de SALON: «Único» (barbería, uñas…) o por largo del cabello. */
export const VARIANTES_SERVICIO = [
  { id: "UNICO", nombre: "Único" },
  { id: "CORTO", nombre: "Cabello corto" },
  { id: "MEDIO", nombre: "Cabello medio" },
  { id: "LARGO", nombre: "Cabello largo" },
] as const;
export type VarianteServicio = (typeof VARIANTES_SERVICIO)[number]["id"];
