import { useMemo, useState } from "react";
import { Printer, Tag, X } from "lucide-react";
import toast from "react-hot-toast";
import InputNumero from "./InputNumero";
import {
  ETIQUETA_ALTO_MM,
  ETIQUETA_ANCHO_MM,
  MAX_ETIQUETAS,
  estiloEtiquetas,
  htmlEtiqueta,
  imprimirEtiquetas,
  itemsEtiquetables,
} from "../../utils/etiquetas";

// Imprimir etiquetas con código de barras de un producto (o de sus variantes):
// se elige cuántas de cada uno y se ve cómo queda la etiqueta.
export default function EtiquetasModal({ producto, onClose, titulo = "Imprimir etiquetas" }) {
  const items = useMemo(() => itemsEtiquetables(producto), [producto]);
  const [cantidades, setCantidades] = useState(() =>
    Object.fromEntries(items.map((it) => [it.clave, it.codigo ? 1 : 0])),
  );
  const total = items.reduce((a, it) => a + (it.codigo ? Number(cantidades[it.clave]) || 0 : 0), 0);
  const muestra = items.find((it) => it.codigo && Number(cantidades[it.clave]) > 0) || items.find((it) => it.codigo);

  const vistaPrevia = useMemo(() => {
    if (!muestra) return "";
    try {
      return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${estiloEtiquetas} body{background:#fff}</style></head><body>${htmlEtiqueta(muestra.nombre, muestra.codigo)}</body></html>`;
    } catch {
      return "";
    }
  }, [muestra]);

  const imprimir = () => {
    if (total < 1) return toast.error("Elegí cuántas etiquetas imprimir");
    if (total > MAX_ETIQUETAS) return toast.error(`Se pueden imprimir hasta ${MAX_ETIQUETAS} etiquetas por vez`);
    try {
      imprimirEtiquetas(items.map((it) => ({ ...it, cantidad: cantidades[it.clave] })));
      onClose();
    } catch {
      toast.error("No se pudo generar el código de barras. Revisá el código del producto.");
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-2 sm:p-4">
      <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl max-h-[92vh] flex flex-col" role="dialog" aria-labelledby="titulo-etiquetas">
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-gray-100 shrink-0">
          <div className="min-w-0">
            <h2 id="titulo-etiquetas" className="text-lg font-semibold text-gray-800">{titulo}</h2>
            <p className="text-sm text-gray-500 break-words">{producto.nombre}</p>
          </div>
          <button type="button" data-cerrar onClick={onClose} aria-label="Cerrar" className="p-1 text-gray-400 hover:text-gray-600">
            <X size={20} />
          </button>
        </div>

        <div className="px-4 sm:px-6 py-4 space-y-4 overflow-y-auto">
          {vistaPrevia && (
            <div className="flex flex-col items-center gap-1">
              <iframe
                title="Vista previa de la etiqueta"
                srcDoc={vistaPrevia}
                className="border border-gray-300 rounded shadow-sm bg-white pointer-events-none"
                style={{ width: `${ETIQUETA_ANCHO_MM}mm`, height: `${ETIQUETA_ALTO_MM}mm`, transform: "scale(1.4)", transformOrigin: "top center", marginBottom: `${ETIQUETA_ALTO_MM * 0.4}mm` }}
              />
              <p className="text-xs text-gray-500">Vista previa · etiqueta de {ETIQUETA_ANCHO_MM} × {ETIQUETA_ALTO_MM} mm</p>
            </div>
          )}

          <div className="rounded-lg border border-gray-200 divide-y divide-gray-100">
            {items.map((it) => (
              <div key={it.clave} className="flex items-center gap-3 px-3 py-2">
                <Tag size={14} className="text-gray-400 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-gray-800 break-words">{it.variante || it.nombre}</p>
                  <p className={`text-xs font-mono ${it.codigo ? "text-gray-500" : "text-red-600 font-sans"}`}>
                    {it.codigo || "Sin código de barras: editá el producto para generarlo"}
                  </p>
                </div>
                <InputNumero
                  value={cantidades[it.clave]}
                  onChange={(v) => setCantidades((c) => ({ ...c, [it.clave]: v }))}
                  decimales={0}
                  disabled={!it.codigo}
                  onFocus={(e) => e.target.select()}
                  aria-label={`Cantidad de etiquetas de ${it.nombre}`}
                  className="w-20 px-2 py-1.5 text-right text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100"
                />
              </div>
            ))}
          </div>
          <p className="text-xs text-gray-500">
            En el cuadro de impresión elegí la impresora de etiquetas, el papel de {ETIQUETA_ANCHO_MM} × {ETIQUETA_ALTO_MM} mm,
            márgenes «Ninguno» y escala 100 %.
          </p>
        </div>

        <div className="flex gap-3 sm:justify-end px-4 sm:px-6 py-3 border-t border-gray-100 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 sm:flex-none sm:w-36 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm hover:bg-gray-50 transition"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={imprimir}
            disabled={total < 1}
            className="flex-1 sm:flex-none sm:w-52 inline-flex items-center justify-center gap-2 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:bg-blue-300 transition"
          >
            <Printer size={16} />
            Imprimir {total} {total === 1 ? "etiqueta" : "etiquetas"}
          </button>
        </div>
      </div>
    </div>
  );
}
