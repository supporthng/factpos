import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LIMITES_EMPRENDEDORES } from "./licencia/emprendedores.js";

const leer = (r: string) => readFileSync(join(__dirname, r), "utf8").replace(/\r\n/g, "\n");
const plan = leer("licencia/emprendedores.ts");
const emitir = leer("fiscal/emitir.ts");
const sesion = leer("rutas/sesion.ts");
const App = leer("../../admin/src/App.tsx");
const Venta = leer("../../terminal/src/Venta.tsx");

describe("FactPOS Lite · plan Emprendedores", () => {
  it("los límites son los acordados: 250 e-CF al mes, aviso al 80 % y 3 usuarios", () => {
    expect(LIMITES_EMPRENDEDORES).toEqual({ ecfMes: 250, usuarios: 3, avisoEcf: 200 });
  });
  it("se reconoce por el nombre del plan y no cambia nada con otros planes ni sin licencia", () => {
    expect(plan).toContain('["emprendedores", "onetech emprendedores"].includes(plano(nombre))');
    expect(plan).toContain("if (tipoEcf === \"E34\" || !(await esPlanEmprendedores())) return;");
    expect(plan).toContain("if (!(await esPlanEmprendedores())) return;");
  });
  it("cuentan todos los tipos de comprobante (también las notas de crédito) salvo los rechazados, por mes de Santo Domingo", () => {
    expect(plan).toContain("estado <> 'RECHAZADO'");
    expect(plan).toContain("date_trunc('month', now() AT TIME ZONE 'America/Santo_Domingo')");
    expect(plan).not.toMatch(/tipo_ecf\s*(=|IN)/);
  });
  it("las notas de crédito nunca se bloquean (anular una factura emitida es obligación fiscal) ni la contingencia", () => {
    expect(plan).toContain('tipoEcf === "E34"');
    expect(emitir).toContain("if (!reservado) await verificarCupoEcf(c, v.tipo_documento);");
    // la verificación va antes de reservar el número e-NCF
    expect(emitir.indexOf("verificarCupoEcf(c, v.tipo_documento)")).toBeLessThan(emitir.indexOf("await asignarEncf(c, v.sucursal_id"));
  });
  it("el límite de usuarios y el administrador único se revisan al crear, reactivar o cambiar de rol", () => {
    expect(plan).toContain("FactPOS Lite tiene un solo administrador.");
    expect(sesion).toContain("await verificarCupoUsuario(pool, s.e, { rolId: b.rolId });");
    expect(sesion).toContain("if (b.activo === true || b.rolId) await verificarCupoUsuario(pool, s.e, { rolId: b.rolId, excluirUsuarioId: id });");
  });
  it("el mensaje de tope aclara que se puede seguir facturando sin comprobante", () => {
    expect(plan).toContain("Puede seguir facturando sin comprobante");
  });
});

describe("Acceso entre la caja y la administración (todo en uno)", () => {
  it("la administración muestra el recuadro Caja solo si este servidor también sirve la caja y es el servidor local", () => {
    expect(App).toContain("useEnlaceCaja()");
    expect(App).toContain("enlaceCaja && esLocal() && (puede(\"*\") || puede(\"venta.crear\") || puede(\"admin.vender\"))");
    expect(leer("../../admin/src/enlaceCaja.ts")).toContain('new URL("../terminal/", location.href)');
  });
  it("la caja muestra un icono a la administración solo si existe y deja en pausa la venta en curso", () => {
    expect(Venta).toContain("{enlaceAdmin && <button");
    expect(Venta).toContain("if (lineas.length) pausar(); location.href = enlaceAdmin;");
    expect(leer("../../terminal/src/enlaceAdmin.ts")).toContain('new URL("../admin/", location.href)');
  });
  it("el contador del plan aparece en el inicio de la administración", () => {
    expect(App).toContain("<ContadorPlanLite />");
    expect(leer("rutas/central-emprendedores.ts")).toContain('app.get("/central/emprendedores/uso"');
  });
  it("con el plan Emprendedores el celular es solo de consulta: el servidor lo fija y la pantalla no deja cambiar de versión", () => {
    const movil = leer("rutas/central-movil.ts");
    expect(plan).toContain('SECCIONES_MOVIL_LITE = ["resumen", "reportes"]');
    expect(movil).toContain("if (await esPlanEmprendedores()) {");
    expect(movil).toContain("soloConsulta: true");
    expect(movil).toContain("SECCIONES_MOVIL_LITE as readonly string[]).includes(x)");
    expect(App).toContain("!(admin && completa && !cfg?.soloConsulta)");
    expect(App).toContain("activa && !cfg?.soloConsulta");
  });
  it("el menú reducido solo se aplica con el plan Emprendedores (el servidor avisa con soloConsulta)", () => {
    expect(App).toContain("const SECCIONES_LITE = new Set([");
    expect(App).toContain("(!cfgMovil?.soloConsulta || enLite(s.id, modulos)) &&");
    expect(App).toContain("SECCIONES_LITE.has(id) || SECCIONES_LITE_RUBRO.has(id)");
    expect(App).toMatch(/SECCIONES_LITE = new Set\([^)]*"ofertas"/);          // las ofertas sí van en Lite
    expect(App).not.toMatch(/SECCIONES_LITE = new Set\([^)]*"traspasos"/);    // los traspasos no (una sola sucursal)
    for (const id of ["vender", "compras", "inventario", "ajustes", "cxc", "cierres", "cotizaciones"]) expect(App).toMatch(new RegExp(`SECCIONES_LITE = new Set\\([^)]*"${id}"`));
  });
  it("la puesta en marcha no lleva a pantallas que el plan Emprendedores no tiene", () => {
    const e = leer("rutas/central-empresas.ts");
    expect(e).toContain('const fuera = new Set(["cajas", "salon", "marca", "correo"]);');
    expect(e).toContain("if (await esPlanEmprendedores()) {");
  });
});

describe("FactPOS Lite es una versión del instalador, no un plan de licencia", () => {
  const leer = (r: string) => readFileSync(new URL(`../../../${r}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  it("el instalador Mono Caja deja FACTPOS_VERSION=LITE y el servidor lo reconoce sin licencia", () => {
    const nsi = leer("instalador/setup/FactPOS.nsi");
    expect(nsi).toMatch(/!ifdef UNA_PC\n\s+StrCpy \$1 "\$1 -Lite"/);
    const ps = leer("instalador/instalar-servidor.ps1");
    expect(ps).toContain("[switch]$Lite");
    expect(ps).toContain("FACTPOS_VERSION=$(if ($Lite)");
    expect(ps).toContain('$vars.FACTPOS_VERSION = "LITE"');   // también al reinstalar sobre una instalación existente
    const lite = leer("apps/servidor/src/licencia/emprendedores.ts");
    expect(lite).toContain("esVersionLiteInstalada");
    expect(lite).toMatch(/if \(esVersionLiteInstalada\(\)\) return true;/);
  });
  it("sin FACTPOS_VERSION ni plan Emprendedores nada cambia (el instalador normal sigue completo)", async () => {
    const { esVersionLiteInstalada } = await import("./licencia/emprendedores.js");
    const antes = process.env.FACTPOS_VERSION;
    delete process.env.FACTPOS_VERSION;
    expect(esVersionLiteInstalada()).toBe(false);
    process.env.FACTPOS_VERSION = "lite";
    expect(esVersionLiteInstalada()).toBe(true);
    if (antes === undefined) delete process.env.FACTPOS_VERSION; else process.env.FACTPOS_VERSION = antes;
  });
});

describe("FactPOS Lite: básico de cada rubro y una sola caja", () => {
  const leer = (r: string) => readFileSync(new URL(`../../../${r}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  it("una sola sucursal y una sola caja, con o sin licencia", () => {
    const c = leer("apps/servidor/src/licencia/cliente.ts");
    expect(c).toContain("esVersionLiteInstalada() ? Math.min(LITE_CAJAS");
    expect(c).toContain("esVersionLiteInstalada() ? Math.min(LITE_SUCURSALES");
  });
  it("el menú Lite suma solo lo propio del rubro, sin las demás pantallas de la versión completa", () => {
    const a = leer("apps/admin/src/App.tsx");
    expect(a).toContain("(!cfgMovil?.soloConsulta || enLite(s.id, modulos))");
    const i = a.indexOf("const SECCIONES_LITE_RUBRO");
    const bloque = a.slice(i, i + 400);
    for (const id of ["farmacia", "nocturno", "lavado", "lavanderia", "gomera", "boutique", "salon"]) expect(bloque).toContain(`"${id}"`);
    for (const fuera of ["precios", "traspasos", "kardex", "impuestos", "padron", "certificacion", "correo", "accesoremoto"]) expect(bloque).not.toContain(`"${fuera}"`);
  });
});
