import { useEffect, useState } from "react";

/**
 * Dirección de la caja cuando este mismo servidor también la sirve (instalación todo en uno: caja, servidor y administración
 * en el mismo equipo). En la nube o si la caja no está en este servidor devuelve null y no se muestra ningún acceso.
 */
export function useEnlaceCaja(): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    try {
      const destino = new URL("../terminal/", location.href);
      fetch(destino, { method: "HEAD", cache: "no-store" })
        .then((r) => { if (vivo && r.ok && /html/i.test(r.headers.get("content-type") ?? "")) setUrl(destino.href); })
        .catch(() => {});
    } catch { /* dirección no válida (otra forma de abrirlo): sin acceso */ }
    return () => { vivo = false; };
  }, []);
  return url;
}
