import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig({
  plugins: [react()],
  define: { __INTERFAZ__: JSON.stringify(new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC") },
  base: "./", // funciona servida desde /terminal/ o /admin/ del servidor
  server: { port: 5173 },
  // Dos entradas con el mismo código: la caja de siempre (index.html) y la Caja v2 de solo cobros (cobros.html)
  build: { target: "es2022", rollupOptions: { input: { index: resolve(__dirname, "index.html"), cobros: resolve(__dirname, "cobros.html") } } },
});
