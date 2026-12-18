import { useState } from "react";
import InputNumero from "./InputNumero";
import { useCotizacion } from "../../hooks/useCotizacion";
import { formatCurrency, formatUSD } from "../../utils/helpers";

// Precio que se puede cargar en pesos o en dólares.
// - `pesos` es siempre el valor real (lo que se guarda).
// - moneda "ars": se escribe en pesos y debajo se ve el equivalente en USD.
// - moneda "usd": se escribe en dólares y debajo se ve el equivalente en pesos,
//   calculado con el valor del dólar cargado en el sistema.
// Para que el campo se reinicie al cambiar de moneda, el padre debe usar
// key={moneda}.
export default function InputPrecio({
  pesos,
  onChange,
  moneda = "ars",
  className = "",
  ...resto
}) {
  const { aUSD, aPesos, venta } = useCotizacion();
  const esUSD = moneda === "usd";
  const calcularUSD = (p) => {
    if (p === "" || p == null) return "";
    const v = aUSD(Number(p));
    return v === null ? "" : Math.round(v * 100) / 100;
  };
  const [usd, setUsd] = useState(() => (esUSD ? calcularUSD(pesos) : ""));
  // Si el precio cambia desde afuera (por ejemplo "Aplicar" o recién llega el
  // valor del dólar), el campo en dólares se recalcula. Lo que escribe la
  // persona no se pisa.
  const [previo, setPrevio] = useState({ pesos, venta, propio: pesos });
  if (pesos !== previo.pesos || venta !== previo.venta) {
    const externo = pesos !== previo.propio || venta !== previo.venta;
    setPrevio({ pesos, venta, propio: pesos });
    if (esUSD && externo) setUsd(calcularUSD(pesos));
  }

  const cambiarUSD = (valor) => {
    setUsd(valor);
    const p = valor === "" ? "" : aPesos(valor);
    if (p === null) return;
    setPrevio((x) => ({ ...x, propio: p }));
    onChange(p);
  };

  const equivalente = esUSD
    ? pesos !== "" && pesos != null
      ? `= ${formatCurrency(pesos)}`
      : null
    : (() => {
        const v = aUSD(Number(pesos) || 0);
        return pesos !== "" && pesos != null && v !== null
          ? `≈ ${formatUSD(v)}`
          : null;
      })();

  return (
    <div>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-xs font-medium pointer-events-none">
          {esUSD ? "US$" : "$"}
        </span>
        <InputNumero
          {...resto}
          value={esUSD ? usd : pesos}
          onChange={esUSD ? cambiarUSD : onChange}
          className={`${className} ${esUSD ? "pl-11" : "pl-7"}`}
        />
      </div>
      {/* La línea del equivalente siempre ocupa su lugar, así los campos
          vecinos quedan alineados aunque uno todavía esté vacío */}
      <p className="text-[11px] leading-4 h-4 mt-0.5 text-gray-500" aria-live="polite">
        {equivalente ?? ""}
      </p>
    </div>
  );
}

// Moneda del precio del producto:
// - Pesos: el precio queda fijo aunque cambie el dólar (fundas, vidrios...).
// - Dólares: se guarda en US$ y el precio en pesos se actualiza solo cada vez
//   que se carga un valor nuevo del dólar.
export function SelectorMoneda({ moneda, onChange }) {
  const { disponible, venta } = useCotizacion();
  const opciones = [
    { v: "ars", t: "Pesos (fijo)" },
    { v: "usd", t: "Dólares (sigue al dólar)" },
  ];
  return (
    <div className="w-full sm:w-auto flex flex-col items-stretch sm:items-end gap-1 sm:gap-0.5 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
        <span className="text-gray-500">Precio en</span>
        <div className="flex sm:inline-flex rounded-lg border border-gray-300 overflow-hidden" role="group" aria-label="Moneda del precio">
          {opciones.map((o) => (
            <button
              key={o.v}
              type="button"
              aria-pressed={moneda === o.v}
              disabled={o.v === "usd" && !disponible}
              onClick={() => onChange(o.v)}
              className={`flex-1 sm:flex-none px-2.5 py-1.5 sm:py-1 transition disabled:opacity-40 disabled:cursor-not-allowed ${
                moneda === o.v
                  ? "bg-blue-600 text-white"
                  : "bg-white text-gray-600 hover:bg-gray-50"
              }`}
            >
              {o.t}
            </button>
          ))}
        </div>
      </div>
      {!disponible ? (
        <span className="text-red-600">
          Sin cotización cargada: solo se puede cargar en pesos
        </span>
      ) : moneda === "usd" ? (
        <span className="text-gray-500">
          El precio en pesos se recalcula con el dólar (hoy $ {new Intl.NumberFormat("es-AR").format(venta)})
        </span>
      ) : (
        <span className="text-gray-500">
          El precio no cambia cuando sube el dólar
        </span>
      )}
    </div>
  );
}
