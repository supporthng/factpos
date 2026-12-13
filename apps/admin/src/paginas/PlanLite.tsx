import { useDatos } from "../ui";

interface Uso { plan: string | null; ecfMes: number; limiteEcf: number; avisoEcf: number; usuarios: number; limiteUsuarios: number }

/** Plan Emprendedores (FactPOS Lite): cuántos comprobantes e-CF lleva el mes. No se muestra con otros planes. */
export function ContadorPlanLite() {
  const { datos } = useDatos<Uso>("/central/emprendedores/uso");
  if (!datos?.plan) return null;
  const pct = Math.min(100, Math.round((datos.ecfMes / datos.limiteEcf) * 100));
  const lleno = datos.ecfMes >= datos.limiteEcf;
  const cerca = datos.ecfMes >= datos.avisoEcf;
  const color = lleno ? "#b42318" : cerca ? "#b54708" : "#0f766e";
  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
        <b>Plan {datos.plan}</b>
        <span style={{ color, fontWeight: 700 }}>Van {datos.ecfMes} de {datos.limiteEcf} comprobantes e-CF este mes</span>
      </div>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={datos.limiteEcf} aria-valuenow={datos.ecfMes}
        style={{ height: 8, borderRadius: 999, background: "rgba(127,127,127,.25)", margin: "8px 0", overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: color }} />
      </div>
      <p className="suave pequeno" style={{ margin: 0 }}>
        {lleno
          ? "Llegó al límite del mes: ya no se emiten más comprobantes e-CF, pero puede seguir facturando sin comprobante, cobrando abonos y anulando. Se reinicia el día 1."
          : cerca
            ? `Se acerca al límite (aviso desde ${datos.avisoEcf}). Las facturas sin comprobante no cuentan.`
            : "Cuentan todos los comprobantes e-CF (facturas y notas de crédito). Las facturas sin comprobante no cuentan."}
        {" "}Usuarios: {datos.usuarios} de {datos.limiteUsuarios}.
      </p>
    </div>
  );
}
