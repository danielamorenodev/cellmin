import { formatCurrency } from "../../utils/helpers";
import { recargoPlan } from "../../utils/cobro";

// Con débito o crédito: qué tarjeta se usa y, en crédito, en cuántas cuotas.
// pago = { metodo, tarjeta_id, cuotas }; cobrado = lo que se cobra en la
// tarjeta (ya con el recargo del plan).
export default function CamposTarjeta({ pago, tarjetas, cobrado, onChange, className = "" }) {
  if (pago.metodo !== "debito" && pago.metodo !== "credito") return null;
  const disponibles = tarjetas.filter((t) => t[pago.metodo]);
  if (disponibles.length === 0) return null;
  const tarjeta = disponibles.find((t) => t.id === pago.tarjeta_id);
  const planes = tarjeta?.planes?.length ? tarjeta.planes : [{ cuotas: 1, recargo: 0 }];
  const recargo = recargoPlan(pago, tarjetas);
  const cuotas = Number(pago.cuotas) || 1;
  const campo =
    "w-full px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500";

  return (
    <div className={`grid gap-2 ${pago.metodo === "credito" ? "grid-cols-2" : "grid-cols-1"} ${className}`}>
      <select
        value={pago.tarjeta_id || ""}
        onChange={(e) => onChange({ tarjeta_id: e.target.value, cuotas: 1 })}
        aria-label="Tarjeta"
        required
        className={`${campo} ${pago.tarjeta_id ? "" : "text-gray-500"}`}
      >
        <option value="">Elegí la tarjeta</option>
        {disponibles.map((t) => (
          <option key={t.id} value={t.id}>
            {t.nombre}
          </option>
        ))}
      </select>
      {pago.metodo === "credito" && (
        <select
          value={pago.cuotas || 1}
          onChange={(e) => onChange({ cuotas: Number(e.target.value) })}
          aria-label="Cuotas"
          disabled={!tarjeta}
          className={campo}
        >
          {planes.map((p) => (
            <option key={p.cuotas} value={p.cuotas}>
              {p.cuotas === 1 ? "1 pago" : `${p.cuotas} cuotas`}
              {p.recargo > 0 ? ` (+${p.recargo}%)` : " (sin recargo)"}
            </option>
          ))}
        </select>
      )}
      {pago.metodo === "credito" && tarjeta && (cobrado || 0) > 0 && (recargo > 0 || cuotas > 1) && (
        <p className="col-span-full text-xs text-orange-700 bg-orange-50 rounded-lg px-3 py-1.5">
          En la tarjeta se cobran <span className="font-semibold">{formatCurrency(cobrado)}</span>
          {cuotas > 1 && ` en ${cuotas} cuotas de ${formatCurrency(cobrado / cuotas)}`}
          {recargo > 0 ? ` (con ${recargo} % de recargo)` : " (sin recargo)"}.
        </p>
      )}
    </div>
  );
}
