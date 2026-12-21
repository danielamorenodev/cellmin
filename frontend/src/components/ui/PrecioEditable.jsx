import { RotateCcw } from "lucide-react";
import InputNumero from "./InputNumero";
import { formatCurrency, precioCambiado } from "../../utils/helpers";

// Precio que se puede cambiar a mano al vender o al cargar una orden.
// - value: precio actual ("" mientras se borra para escribir otro)
// - lista: precio de lista; si el precio cambió, se ve tachado con el botón
//   para volver a él

export default function PrecioEditable({ value, lista, onChange, etiqueta, className = "" }) {
  const cambiado = precioCambiado(value, lista);
  const vacio = value === "" || value == null;
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 ${className}`}>
      <span className="relative inline-flex">
        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-gray-400 pointer-events-none">$</span>
        <InputNumero
          value={value}
          onChange={onChange}
          aria-label={`Precio de ${etiqueta}`}
          title="Podés cambiar el precio para esta venta u orden"
          onFocus={(e) => e.target.select()}
          className={`w-28 h-7 pl-5 pr-2 text-right text-xs font-medium bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
            vacio ? "border-red-400" : cambiado ? "border-amber-400" : "border-gray-300"
          }`}
        />
      </span>
      {cambiado && (
        <>
          <span className="text-xs text-gray-400 line-through" title="Precio de lista">
            {formatCurrency(lista)}
          </span>
          <button
            type="button"
            onClick={() => onChange(lista)}
            title="Volver al precio de lista"
            aria-label={`Volver al precio de lista de ${etiqueta}`}
            className="p-0.5 rounded text-gray-400 hover:text-blue-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <RotateCcw size={12} />
          </button>
        </>
      )}
    </span>
  );
}
