import { useEffect, useState } from "react";

/**
 * Dirección de la administración cuando este mismo servidor también la sirve (instalación todo en uno).
 * Si no está disponible devuelve null y la caja no muestra el botón.
 */
export function useEnlaceAdmin(): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    try {
      const destino = new URL("../admin/", location.href);
      fetch(destino, { method: "HEAD", cache: "no-store" })
        .then((r) => { if (vivo && r.ok && /html/i.test(r.headers.get("content-type") ?? "")) setUrl(destino.href); })
        .catch(() => {});
    } catch { /* dirección no válida: sin botón */ }
    return () => { vivo = false; };
  }, []);
  return url;
}
