import { useMemo, useRef, useState } from "react";
import { Search, ScanBarcode, X, Check } from "lucide-react";
import toast from "react-hot-toast";
import Paginacion from "./Paginacion";
import { SUCURSALES, coincideCodigo, formatCurrency, normalCodigo, stockEn } from "../../utils/helpers";

const POR_PAGINA = 4;
const normal = (t) => String(t || "").trim().toLowerCase();

// Stock de un producto (con variantes, la suma) en una sucursal
const stockDe = (p, suc) =>
  p.tiene_variantes ? (p.variantes || []).reduce((a, v) => a + stockEn(v, suc), 0) : stockEn(p, suc);

// Elegir un producto (y su variante): buscador, lista de 4 por página y
// lector de código de barras (Enter con un código exacto lo elige directo,
// también la variante). Muestra el stock de cada sucursal o, si se pasa
// "sucursal", el de esa. "elegido": {producto_id, variante_nombre} resaltado.
// "mostrarPrecio": el precio de venta (para vender o cambiar; no en ingresos).
export default function SelectorProducto({
  productos,
  onElegir,
  sucursal,
  elegido,
  exigirStock = false,
  mostrarPrecio = false,
  autoFocus = false,
  placeholder = "Buscar por nombre o escanear el código de barras...",
}) {
  const [texto, setTexto] = useState("");
  const [pagina, setPagina] = useState(1);
  const [abiertoId, setAbiertoId] = useState(null); // producto con variantes desplegado
  const inputRef = useRef(null);

  const t = normal(texto);
  const filtrados = useMemo(
    () =>
      productos
        .filter((p) => p.activo !== false)
        .filter(
          (p) =>
            !t ||
            normal(p.nombre).includes(t) ||
            coincideCodigo(p.codigo_barras, t) ||
            coincideCodigo(p.sku, t) ||
            (p.variantes || []).some(
              (v) => normal(v.nombre).includes(t) || coincideCodigo(v.codigo_barras, t) || coincideCodigo(v.sku, t),
            ),
        )
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    [productos, t],
  );
  const visibles = filtrados.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  const sinStock = (item) => exigirStock && sucursal && stockEn(item, sucursal) <= 0;

  const elegir = (p, v = null) => {
    if (p.tiene_variantes && !v) {
      setAbiertoId(abiertoId === p.id ? null : p.id);
      return;
    }
    if (sinStock(v || p)) {
      toast.error("No hay stock en esta sucursal");
      return;
    }
    onElegir(p, v);
    setAbiertoId(null);
  };

  // Enter: un código exacto (lector) elige el producto o la variante; si no,
  // el único resultado de la búsqueda
  const alEnter = () => {
    if (!t) return;
    const c = normalCodigo(t);
    const igual = (x) => !!c && (normalCodigo(x.codigo_barras) === c || normalCodigo(x.sku) === c);
    for (const p of productos) {
      if (p.activo === false) continue;
      const v = (p.variantes || []).find(igual);
      if (v) {
        setTexto("");
        return elegir(p, v);
      }
      if (igual(p)) {
        // Con variantes, el código del producto lo muestra para elegir la variante
        setTexto(p.tiene_variantes ? p.nombre : "");
        setPagina(1);
        if (p.tiene_variantes) return setAbiertoId(p.id);
        return elegir(p);
      }
    }
    if (filtrados.length === 1) elegir(filtrados[0]);
    else if (!filtrados.length) toast.error(`No hay ningún producto con el nombre o código «${texto.trim()}»`);
    // Lo escrito queda seleccionado: el próximo escaneo lo reemplaza
    inputRef.current?.select();
  };

  const textoStock = (item) =>
    sucursal
      ? `Stock: ${stockEn(item, sucursal)}`
      : SUCURSALES.map((s, k) => `S${k + 1}: ${stockEn(item, s.value)}`).join(" · ");
  const textoStockProducto = (p) =>
    sucursal
      ? `Stock: ${stockDe(p, sucursal)}`
      : SUCURSALES.map((s, k) => `S${k + 1}: ${stockDe(p, s.value)}`).join(" · ");

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          autoFocus={autoFocus}
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            setPagina(1);
            setAbiertoId(null);
          }}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault(); // el lector termina con Enter: no envía el formulario
            alEnter();
          }}
          placeholder={placeholder}
          aria-label="Buscar producto"
          className="w-full pl-9 pr-9 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        {texto ? (
          <button
            type="button"
            onClick={() => {
              setTexto("");
              setPagina(1);
              inputRef.current?.focus();
            }}
            aria-label="Limpiar búsqueda"
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-500 hover:text-gray-700"
          >
            <X size={16} />
          </button>
        ) : (
          <ScanBarcode size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
        )}
      </div>

      <div className="space-y-1">
        {visibles.length === 0 ? (
          <p className="text-sm text-gray-500 text-center py-4">
            {t ? "No hay productos con ese nombre o código." : "No hay productos cargados."}
          </p>
        ) : (
          visibles.map((p) => {
            const esElegido = elegido?.producto_id === p.id;
            const abierto = abiertoId === p.id || (esElegido && p.tiene_variantes && abiertoId == null);
            return (
              <div key={p.id}>
                <button
                  type="button"
                  onClick={() => elegir(p)}
                  aria-expanded={p.tiene_variantes ? abierto : undefined}
                  className={`w-full flex items-center justify-between gap-3 p-3 rounded-xl border transition text-left ${
                    esElegido ? "border-blue-500 bg-blue-50" : "border-gray-200 hover:border-gray-300 hover:bg-gray-50"
                  } ${!p.tiene_variantes && sinStock(p) ? "opacity-60" : ""}`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-800 line-clamp-2 break-words">{p.nombre}</p>
                    <p className="text-xs text-gray-500">
                      {p.tiene_variantes ? `${p.variantes?.length || 0} variantes · ` : ""}
                      {textoStockProducto(p)}
                      {p.codigo_barras ? ` · ${p.codigo_barras}` : ""}
                    </p>
                  </div>
                  {mostrarPrecio && !p.tiene_variantes && (
                    <span className={`text-sm font-bold shrink-0 ${esElegido ? "text-blue-600" : "text-gray-600"}`}>
                      {formatCurrency(p.precio_venta)}
                    </span>
                  )}
                </button>
                {p.tiene_variantes && abierto && (
                  <div className="mt-1 ml-3 pl-3 border-l-2 border-blue-200 flex flex-wrap gap-1.5 py-1">
                    {(p.variantes || []).map((v) => {
                      const varElegida = esElegido && elegido?.variante_nombre === v.nombre;
                      return (
                        <button
                          key={v.nombre}
                          type="button"
                          onClick={() => elegir(p, v)}
                          className={`px-2.5 py-1.5 rounded-lg border text-left text-xs transition ${
                            varElegida
                              ? "border-blue-500 bg-blue-50 text-blue-800"
                              : "border-gray-200 hover:bg-gray-50 text-gray-700"
                          } ${sinStock(v) ? "opacity-60" : ""}`}
                        >
                          <span className="flex items-center gap-1 font-medium">
                            {varElegida && <Check size={12} />}
                            {v.nombre}
                          </span>
                          <span className="block text-gray-500">
                            {mostrarPrecio ? `${formatCurrency(v.precio_venta)} · ` : ""}
                            {textoStock(v)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      <Paginacion
        nombre={["producto", "productos"]}
        total={filtrados.length}
        porPagina={POR_PAGINA}
        paginaActual={pagina}
        onChange={setPagina}
        compacto
      />
    </div>
  );
}
