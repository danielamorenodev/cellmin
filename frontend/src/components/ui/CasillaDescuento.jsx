import { descuentoOpcional, textoPct } from "../../utils/cobro";

// «Aplicar descuento en efectivo (−10 %)»: el descuento en efectivo no se
// aplica solo, hay que marcarlo en el pago. Solo se muestra si el medio tiene
// un descuento configurado en Medios de pago.
export default function CasillaDescuento({ pago, ajustes, onChange, className = "" }) {
  if (!descuentoOpcional(pago.metodo, ajustes)) return null;
  return (
    <label
      className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-sm cursor-pointer select-none ${
        pago.aplicar_descuento ? "border-green-300 bg-green-50 text-green-800" : "border-gray-200 bg-white text-gray-700"
      } ${className}`}
    >
      <input
        type="checkbox"
        checked={!!pago.aplicar_descuento}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 text-green-600"
      />
      Aplicar descuento en efectivo ({textoPct(ajustes.efectivo)})
    </label>
  );
}
