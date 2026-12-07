import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PERMISOS } from "./sesion.js";

const sql = readFileSync(join(__dirname, "../../../db/migrations/0181_rol_encargado.sql"), "utf8").replace(/\r\n/g, "\n");
const permisos = [...(sql.match(/ARRAY\[([^\]]+)\]/)?.[1] ?? "").matchAll(/'([^']+)'/g)].map((m) => m[1]);

describe("Rol «Encargado»", () => {
  it("crea el rol para cada empresa, sin duplicarlo si ya existe", () => {
    expect(sql).toContain("'Encargado'");
    expect(sql).toContain("FROM empresas e");
    expect(sql).toContain("NOT EXISTS");
    expect(sql).toContain("lower(r.nombre) = 'encargado'");
  });
  it("tiene lo que pidió el cliente: productos, precios, compras, inventario, facturas, anular, reportes y cierres", () => {
    expect(permisos).toEqual(expect.arrayContaining(["admin.productos", "admin.precios", "admin.compras", "admin.inventario", "admin.facturas", "venta.anular", "admin.reportes", "admin.cierres"]));
  });
  it("no recibe permisos de más: ni usuarios, ni configuración, ni fiscal", () => {
    expect(permisos).not.toContain("*");
    expect(permisos.some((p) => ["admin.usuarios", "admin.config", "admin.fiscal"].includes(p))).toBe(false);
  });
  it("todos sus permisos existen en el catálogo de «Usuarios y roles» (o son de caja)", () => {
    const catalogo = new Set(PERMISOS.map((p) => p.id));
    for (const p of permisos) expect(catalogo.has(p), p).toBe(true);
  });
});
