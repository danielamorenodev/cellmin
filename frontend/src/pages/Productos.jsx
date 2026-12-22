import { useSearchParams, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import SelectorCategoria from "../components/ui/SelectorCategoria";
import InputNumero from "../components/ui/InputNumero";
import InputPrecio, { SelectorMoneda } from "../components/ui/InputPrecio";
import { categoriasService } from "../services/categorias.service";
import { useState, useEffect } from "react";
import {
  Printer,
  Filter,
  Plus,
  PackagePlus,
  Edit,
  Trash2,
  Package,
  Search,
  PlusCircle,
  ChevronDown,
  ChevronUp,
  Download,
  Tag,
  ToggleLeft,
  Eye,
  AlertTriangle,
  ScanBarcode,
  X,
  RefreshCw,
  Info,
} from "lucide-react";
import MenuAcciones from "../components/ui/MenuAcciones";
import EtiquetasModal from "../components/ui/EtiquetasModal";
import { productosService } from "../services/productos.service";
import toast from "react-hot-toast";
import { confirmar } from "../utils/confirmar";
import PrecioUSD from "../components/ui/PrecioUSD";
import { useCotizacion } from "../hooks/useCotizacion";
import ThOrdenable from "../components/ui/ThOrdenable";
import { useTabla } from "../hooks/useTabla";
import {
  formatCurrency,
  formatDate,
  SUCURSALES,
  nombreSucursal,
  stockEn,
  minimoEn,
  bajoMinimo,
  esCategoriaCelulares,
  idsFiltro, mensajeError, buscarEnProducto, seleccionarAlEscanear } from "../utils/helpers";
import FiltroCategorias from "../components/ui/FiltroCategorias";
import { exportarListaPrecios } from "../utils/exportExcel";
import Paginacion from "../components/ui/Paginacion";
import EncabezadoPagina from "../components/ui/EncabezadoPagina";

const mapaVacio = (valor = 0) =>
  Object.fromEntries(SUCURSALES.map((s) => [s.value, valor]));

const mapaDe = (item, campo) =>
  Object.fromEntries(
    SUCURSALES.map((s) => [
      s.value,
      campo === "stock" ? stockEn(item, s.value) : minimoEn(item, s.value),
    ]),
  );

const aEntero = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
};

const mapaAEnteros = (m) =>
  Object.fromEntries(SUCURSALES.map((s) => [s.value, aEntero(m?.[s.value])]));

// Sucursales cuyo stock llegó a su mínimo o está por debajo
const sucursalesBajas = (item) =>
  SUCURSALES.filter((s) => bajoMinimo(item, s.value));

const tieneStockBajo = (item) => sucursalesBajas(item).length > 0;

const stockTotalDe = (item) => item?.stock_actual ?? 0;

// Stock de un producto en una sucursal (suma de variantes si tiene) y si está bajo su mínimo
const stockDeSucursal = (p, suc) =>
  p.tiene_variantes
    ? (p.variantes || []).reduce((a, v) => a + stockEn(v, suc), 0)
    : stockEn(p, suc);
const bajoEnSucursal = (p, suc) =>
  p.tiene_variantes
    ? (p.variantes || []).some((v) => bajoMinimo(v, suc))
    : bajoMinimo(p, suc);

// Celda de stock de una sucursal: un solo número, en rojo si llegó al mínimo
function CeldaStock({ producto, sucursal }) {
  const bajo = bajoEnSucursal(producto, sucursal);
  return (
    <span
      title={bajo ? "Stock en el mínimo o por debajo: hay que reponer" : undefined}
      className={`inline-flex items-center gap-1 text-sm ${
        bajo ? "font-semibold text-red-600" : "text-gray-700"
      }`}
    >
      {bajo && <AlertTriangle size={13} />}
      {stockDeSucursal(producto, sucursal)}
    </span>
  );
}

// Total + desglose chico por sucursal, con alerta por sucursal
function StockDesglose({ item }) {
  const bajas = sucursalesBajas(item);
  const bajo = bajas.length > 0;
  return (
    <div className="inline-flex flex-col items-center gap-1">
      <span
        className={`inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-medium ${
          bajo ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"
        }`}
      >
        Total {stockTotalDe(item)}
      </span>
      <span className="text-[11px] text-gray-500 whitespace-nowrap">
        {SUCURSALES.map((s, i) => (
          <span
            key={s.value}
            className={
              bajas.some((b) => b.value === s.value)
                ? "text-red-600 font-medium"
                : ""
            }
          >
            {i > 0 && " · "}S{i + 1}: {stockEn(item, s.value)}
          </span>
        ))}
      </span>
      {bajo && (
        <span className="text-[11px] text-red-600">
          Stock bajo: {bajas.map((b) => nombreSucursal(b.value)).join(", ")}
        </span>
      )}
    </div>
  );
}

// Estilos comunes del formulario de producto
const CAMPO =
  "w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100 disabled:text-gray-500";
const ETIQUETA = "block text-xs font-medium text-gray-600 mb-1";

// Venta por debajo del costo: se avisa (no se bloquea: puede ser una liquidación)
const debajoDelCosto = (costo, venta) =>
  parseFloat(costo) > 0 && parseFloat(venta) > 0 && parseFloat(venta) < parseFloat(costo);
function AvisoMargen({ costo, venta }) {
  if (!debajoDelCosto(costo, venta)) return null;
  return (
    <p role="alert" className="col-span-full text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
      El precio de venta es menor que el costo: se pierde {formatCurrency(parseFloat(costo) - parseFloat(venta))} por unidad.
    </p>
  );
}

// Sección del formulario con un subtítulo discreto
function Seccion({ titulo, accion, children }) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
          {titulo}
        </h3>
        {accion}
      </div>
      {children}
    </section>
  );
}

// Stock por sucursal como una tabla chica: cada fila es una sucursal
function StockPorSucursal({ stock, minimo, onStock, onMinimo, stockSoloLectura, soloMinimo }) {
  if (soloMinimo)
    return (
      <div>
        <table className="tabla-form w-full text-sm">
          <thead>
            <tr className="text-xs text-gray-500">
              <th className="text-left font-medium pb-1 w-1/2">Sucursal</th>
              <th className="text-left font-medium pb-1 pl-2">Stock mínimo</th>
            </tr>
          </thead>
          <tbody>
            {SUCURSALES.map((s) => (
              <tr key={s.value}>
                <td className="py-1 pr-2 text-gray-700">{s.label}</td>
                <td className="py-1 pl-2">
                  <InputNumero
                    value={minimo?.[s.value] ?? 0}
                    onChange={(v) => onMinimo(s.value, v)}
                    decimales={0}
                    aria-label={`Stock mínimo en ${s.label}`}
                    className={CAMPO}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-gray-500 mt-1">
          El stock entra con el ingreso de mercadería. Stock mínimo: al llegar a ese
          número el sistema avisa que hay que reponer (0 = sin aviso).
        </p>
      </div>
    );
  return (
    <div>
      <table className="tabla-form w-full text-sm">
        <thead>
          <tr className="text-xs text-gray-500">
            <th className="text-left font-medium pb-1 w-1/3">Sucursal</th>
            <th className="text-left font-medium pb-1 px-2">
              {stockSoloLectura ? "Stock actual" : "Stock inicial *"}
            </th>
            <th className="text-left font-medium pb-1 pl-2">Stock mínimo</th>
          </tr>
        </thead>
        <tbody>
          {SUCURSALES.map((s) => (
            <tr key={s.value}>
              <td className="py-1 pr-2 text-gray-700">{s.label}</td>
              <td className="py-1 px-2">
                <InputNumero
                  value={stock?.[s.value] ?? ""}
                  onChange={(v) => onStock(s.value, v)}
                  decimales={0}
                  disabled={stockSoloLectura}
                  required={!stockSoloLectura}
                  placeholder="Cantidad"
                  aria-label={`${stockSoloLectura ? "Stock actual" : "Stock inicial"} en ${s.label}`}
                  className={CAMPO}
                />
              </td>
              <td className="py-1 pl-2">
                <InputNumero
                  value={minimo?.[s.value] ?? 0}
                  onChange={(v) => onMinimo(s.value, v)}
                  decimales={0}
                  aria-label={`Stock mínimo en ${s.label}`}
                  className={CAMPO}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-gray-500 mt-1">
        {stockSoloLectura
          ? "El stock cambia con ingresos de mercadería, remitos o ajustes (Inventario). "
          : "Stock inicial: cantidad con la que empieza el inventario. "}
        Stock mínimo: al llegar a ese número el sistema avisa que hay que
        reponer (0 = sin aviso).
      </p>
    </div>
  );
}

// Código de barras: se escanea o se escribe; si el producto no tiene, se
// genera uno interno (con el botón o, si queda vacío, al guardar).
function CampoCodigo({ value, onChange, id }) {
  return (
    <div className="flex gap-2">
      <div className="relative flex-1">
        <ScanBarcode
          size={16}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
        />
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Escanear o escribir"
          className={`${CAMPO} pl-9`}
        />
      </div>
      <button
        type="button"
        onClick={() => onChange(generarCodigoBarras())}
        title="Generar un código interno para productos sin código de barras"
        className="inline-flex items-center gap-1 px-3 py-2 border border-gray-300 text-gray-600 rounded-lg text-xs hover:bg-gray-50 transition whitespace-nowrap"
      >
        <RefreshCw size={13} /> Generar interno
      </button>
    </div>
  );
}

// Nombre de la primera variante repetida (comparando sin mayúsculas ni espacios de más)
const normalNombre = (t) => String(t || "").trim().replace(/\s+/g, " ").toLowerCase();
function varianteRepetida(variantes) {
  const vistos = new Set();
  for (const v of variantes) {
    const n = normalNombre(v.nombre);
    if (!n) continue;
    if (vistos.has(n)) return v.nombre.trim();
    vistos.add(n);
  }
  return null;
}

// Código interno para productos y variantes sin código propio: nunca repite uno
// ya generado en esta sesión (el servidor no acepta códigos repetidos)
let ultimoCodigo = 0;
const generarCodigoBarras = () => {
  ultimoCodigo = Math.max(Date.now() * 10 + Math.floor(Math.random() * 10), ultimoCodigo + 1);
  return String(ultimoCodigo).slice(-13);
};

function VarianteForm({
  variante,
  index,
  onChange,
  onRemove,
  precioGlobal,
  moneda,
  soloMinimo,
}) {
  const simbolo = moneda === "usd" ? "US$" : "$";
  return (
    <div className="border border-gray-200 rounded-lg p-3 space-y-3">
      <div className="flex gap-2 items-end">
        <div className="flex-1">
          <label className={ETIQUETA}>Variante {index + 1} *</label>
          <input
            type="text"
            required
            value={variante.nombre}
            onChange={(e) => onChange(index, "nombre", e.target.value)}
            placeholder="ej.: Negro 128 GB"
            className={CAMPO}
          />
        </div>
        <button
          type="button"
          onClick={onRemove}
          title="Quitar variante"
          aria-label={`Quitar variante ${index + 1}`}
          className="p-2 mb-0.5 text-gray-400 hover:text-red-600"
        >
          <Trash2 size={16} />
        </button>
      </div>
      <div>
        <label className={ETIQUETA}>Código de barras</label>
        <CampoCodigo
          value={variante.codigo_barras || ""}
          onChange={(v) => onChange(index, "codigo_barras", v)}
        />
      </div>
      {!precioGlobal && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={ETIQUETA}>Precio de costo ({simbolo}) *</label>
            <InputPrecio
              pesos={variante.precio_costo}
              onChange={(v) => onChange(index, "precio_costo", v)}
              required
              moneda={moneda}
              key={moneda}
              className={CAMPO}
            />
          </div>
          <div>
            <label className={ETIQUETA}>Precio de venta ({simbolo}) *</label>
            <InputPrecio
              pesos={variante.precio_venta}
              onChange={(v) => onChange(index, "precio_venta", v)}
              required
              moneda={moneda}
              key={moneda}
              className={CAMPO}
            />
          </div>
          <AvisoMargen costo={variante.precio_costo} venta={variante.precio_venta} />
        </div>
      )}
      <StockPorSucursal
        stock={variante.stock_sucursal}
        minimo={variante.stock_minimo_sucursal}
        onStock={(suc, v) =>
          onChange(index, "stock_sucursal", { ...variante.stock_sucursal, [suc]: v })
        }
        onMinimo={(suc, v) =>
          onChange(index, "stock_minimo_sucursal", {
            ...variante.stock_minimo_sucursal,
            [suc]: v,
          })
        }
        stockSoloLectura={!!variante.nombre_original}
        soloMinimo={soloMinimo && !variante.nombre_original}
      />
    </div>
  );
}

// Opción del bloque "Características": casilla con su explicación
function Opcion({ id, checked, onChange, titulo, ayuda, children }) {
  return (
    <div className="px-3 py-2.5">
      <label htmlFor={id} className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          id={id}
          checked={checked}
          onChange={onChange}
          className="w-4 h-4 mt-0.5 shrink-0 text-blue-600"
        />
        <span className="text-sm">
          <span className="font-medium text-gray-800">{titulo}</span>
          <span className="block text-xs text-gray-500">{ayuda}</span>
        </span>
      </label>
      {checked && children}
    </div>
  );
}

// sinStockInicial: se crea desde un ingreso de mercadería, así que el stock
// entra con ese ingreso (acá solo se configura el mínimo)
// Si todas las variantes tienen el mismo precio, lo devuelve ({costo, venta})
function precioComunDe(producto) {
  const vs = producto?.tiene_variantes ? producto.variantes || [] : [];
  if (vs.length === 0) return null;
  const { precio_costo: costo, precio_venta: venta } = vs[0];
  if (venta == null) return null;
  const iguales = vs.every((v) => v.precio_costo === costo && v.precio_venta === venta);
  return iguales ? { costo: costo ?? "", venta } : null;
}

export function ProductoModal({ producto, categorias, onClose, onSave, sinStockInicial = false, permitirImprimir = false }) {
  const [form, setForm] = useState({
    nombre: producto?.nombre || "",
    descripcion: producto?.descripcion || "",
    categoria_id: producto?.categoria_id || "",
    codigo_barras: producto?.codigo_barras || "",
    unidad_medida: "unidad",
    tiene_variantes: producto?.tiene_variantes || false,
    pide_imei: producto?.pide_imei || false,
    sin_descuento_medio: producto?.sin_descuento_medio || false,
    variantes: (producto?.variantes || []).map((v) => ({
      ...v,
      // Variante que ya existía: su stock no se edita acá (aunque se le cambie el nombre)
      nombre_original: v.nombre,
      stock_sucursal: mapaDe(v, "stock"),
      stock_minimo_sucursal: mapaDe(v, "minimo"),
    })),
    precio_costo: producto?.precio_costo || "",
    precio_venta: producto?.precio_venta || "",
    // Precio en dólares: el precio en pesos se actualiza con el dólar
    precio_en_usd: producto?.precio_en_usd || false,
    stock_sucursal: producto ? mapaDe(producto, "stock") : mapaVacio(""),
    stock_minimo_sucursal: producto ? mapaDe(producto, "minimo") : mapaVacio(0),
  });
  // "Mismo precio para todas las variantes": si las variantes ya comparten
  // precio, arranca marcado y con ese precio (antes aparecía vacío)
  const preciosIniciales = precioComunDe(producto);
  const [precioGlobal, setPrecioGlobal] = useState(!!preciosIniciales);
  const moneda = form.precio_en_usd ? "usd" : "ars";
  const setMoneda = (m) => setForm((f) => ({ ...f, precio_en_usd: m === "usd" }));
  const cotizacion = useCotizacion();
  // Pesos -> dólares para guardar el precio en US$ (2 decimales)
  const enUSD = (pesos) => {
    if (pesos === "" || pesos == null || Number.isNaN(Number(pesos))) return null;
    const v = cotizacion.aUSD(Number(pesos));
    return v === null ? null : Math.round(v * 100) / 100;
  };
  const [precioCostoGlobal, setPrecioCostoGlobal] = useState(preciosIniciales?.costo ?? "");
  const [precioVentaGlobal, setPrecioVentaGlobal] = useState(preciosIniciales?.venta ?? "");

  // Precio de referencia para una variante nueva: el precio común, el de la
  // última variante o el del producto (si todavía no tenía variantes)
  const precioDeReferencia = () => {
    if (precioGlobal && precioVentaGlobal !== "")
      return { costo: precioCostoGlobal, venta: precioVentaGlobal };
    const ultima = [...form.variantes].reverse().find((v) => v.precio_venta !== "" && v.precio_venta != null);
    if (ultima) return { costo: ultima.precio_costo ?? "", venta: ultima.precio_venta };
    if (form.precio_venta !== "" && form.precio_venta != null)
      return { costo: form.precio_costo ?? "", venta: form.precio_venta };
    return { costo: "", venta: "" };
  };

  const marcarPrecioGlobal = (marcado) => {
    if (marcado && precioVentaGlobal === "") {
      const ref = precioDeReferencia();
      setPrecioCostoGlobal(ref.costo);
      setPrecioVentaGlobal(ref.venta);
    }
    setPrecioGlobal(marcado);
  };

  const cambiarTieneVariantes = (marcado) => {
    if (marcado) {
      // El precio que ya tenía el producto pasa a ser el de las variantes
      const tienePrecio = form.precio_venta !== "" && form.precio_venta != null;
      if (tienePrecio) {
        setPrecioCostoGlobal(form.precio_costo ?? "");
        setPrecioVentaGlobal(form.precio_venta);
        setPrecioGlobal(true);
      }
    }
    setForm({ ...form, tiene_variantes: marcado, variantes: [] });
  };
  const [loading, setLoading] = useState(false);

  const handleVarianteChange = (index, field, value) => {
    const newVariantes = [...form.variantes];
    newVariantes[index] = { ...newVariantes[index], [field]: value };
    setForm({ ...form, variantes: newVariantes });
  };

  const addVariante = () => {
    setForm({
      ...form,
      variantes: [
        ...form.variantes,
        {
          nombre: "",
          codigo_barras: "",
          precio_costo: precioDeReferencia().costo,
          precio_venta: precioDeReferencia().venta,
          stock_sucursal: mapaVacio(""),
          stock_minimo_sucursal: mapaVacio(0),
        },
      ],
    });
  };

  const removeVariante = (index) => {
    setForm({
      ...form,
      variantes: form.variantes.filter((_, i) => i !== index),
    });
  };

  const aplicarPrecioGlobal = () => {
    if (precioCostoGlobal === "" && precioVentaGlobal === "") return;
    const newVariantes = form.variantes.map((v) => ({
      ...v,
      precio_costo: precioCostoGlobal === "" ? v.precio_costo : parseFloat(precioCostoGlobal),
      precio_venta: precioVentaGlobal === "" ? v.precio_venta : parseFloat(precioVentaGlobal),
    }));
    setForm({ ...form, variantes: newVariantes });
    toast.success("Precios aplicados a todas las variantes");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    // "Crear e imprimir": después de crear se abre la impresión de etiquetas
    const imprimir = e.nativeEvent?.submitter?.dataset?.imprimir === "1";
    if (!form.categoria_id) {
      toast.error("Seleccioná una categoría");
      return;
    }
    setLoading(true);
    try {
      let variantes = form.variantes;
      if (form.tiene_variantes && precioGlobal) {
        // Con "mismo precio", se guarda ese precio en todas (aunque no se toque "Aplicar")
        if (precioVentaGlobal === "" || !(parseFloat(precioVentaGlobal) > 0)) {
          toast.error("Cargá el precio de venta de las variantes");
          setLoading(false);
          return;
        }
        variantes = form.variantes.map((v) => ({
          ...v,
          precio_costo: precioCostoGlobal === "" ? 0 : parseFloat(precioCostoGlobal),
          precio_venta: parseFloat(precioVentaGlobal),
        }));
      }
      if (form.tiene_variantes) {
        if (variantes.length === 0) {
          toast.error("Agregá al menos una variante");
          setLoading(false);
          return;
        }
        // Dos variantes con el mismo nombre (sin importar mayúsculas ni espacios) no se permiten
        const repetida = varianteRepetida(variantes);
        if (repetida) {
          toast.error(`La variante «${repetida}» está repetida: cada variante tiene que tener un nombre distinto`);
          setLoading(false);
          return;
        }
        const sinPrecio = variantes.find((v) => !(parseFloat(v.precio_venta) > 0));
        if (sinPrecio) {
          toast.error(`Falta el precio de venta de la variante «${sinPrecio.nombre || "sin nombre"}»`);
          setLoading(false);
          return;
        }
        variantes = variantes.map((v) => ({
          ...v,
          precio_costo: parseFloat(v.precio_costo) || 0,
          precio_venta: parseFloat(v.precio_venta),
        }));
        const falta = variantes.some(
          (v) =>
            !v.nombre_original &&
            SUCURSALES.some(
              (s) => v.stock_sucursal?.[s.value] === "" || v.stock_sucursal?.[s.value] == null,
            ),
        );
        if (falta) {
          toast.error("Cargá el stock inicial de cada sucursal en las variantes nuevas");
          setLoading(false);
          return;
        }
      }
      variantes = variantes.map((v) => {
        // eslint-disable-next-line no-unused-vars
        const { stock_actual, stock_minimo, stock_sucursal, ...resto } = v;
        const base = {
          ...resto,
          // sin código de barras propio: se le genera uno interno
          codigo_barras: v.codigo_barras || generarCodigoBarras(),
          stock_minimo_sucursal: mapaAEnteros(v.stock_minimo_sucursal),
        };
        // El stock de variantes existentes no se envía: solo cambia por movimientos
        if (form.precio_en_usd) {
          base.precio_costo_usd = enUSD(v.precio_costo);
          base.precio_venta_usd = enUSD(v.precio_venta);
        } else {
          base.precio_costo_usd = null;
          base.precio_venta_usd = null;
        }
        return v.nombre_original
          ? base
          : { ...base, stock_sucursal: mapaAEnteros(stock_sucursal) };
      });
      // eslint-disable-next-line no-unused-vars
      const { stock_sucursal, stock_minimo_sucursal, ...formBase } = form;
      const data = {
        ...formBase,
        variantes,
        precio_costo: form.tiene_variantes
          ? null
          : parseFloat(form.precio_costo),
        precio_venta: form.tiene_variantes
          ? null
          : parseFloat(form.precio_venta),
        stock_minimo_sucursal: form.tiene_variantes
          ? mapaVacio(0)
          : mapaAEnteros(stock_minimo_sucursal),
        codigo_barras: form.codigo_barras || generarCodigoBarras(),
      };
      if (form.precio_en_usd && !form.tiene_variantes) {
        data.precio_costo_usd = enUSD(form.precio_costo);
        data.precio_venta_usd = enUSD(form.precio_venta);
      }
      // En la creación el stock inicial va en el producto o en cada variante;
      // en la edición el backend ignora el stock existente.
      if (!producto) {
        data.stock_sucursal = form.tiene_variantes
          ? mapaVacio(0)
          : mapaAEnteros(stock_sucursal);
      }
      const perdida = form.tiene_variantes
        ? variantes.filter((v) => debajoDelCosto(v.precio_costo, v.precio_venta)).map((v) => v.nombre || "sin nombre")
        : debajoDelCosto(data.precio_costo, data.precio_venta)
          ? [data.nombre]
          : [];
      if (perdida.length) {
        const seguir = await confirmar({
          titulo: "Precio de venta menor que el costo",
          mensaje: `¿Estás seguro de que querés guardar ${form.tiene_variantes ? "variantes" : "el producto"} con un precio de venta menor que el costo?`,
          detalle: form.tiene_variantes ? `Variantes: ${perdida.join(", ")}.` : "Cada venta va a dar pérdida.",
          textoConfirmar: "Sí, guardar igual",
          textoCancelar: "No, revisar el precio",
          peligro: true,
        });
        if (!seguir) {
          setLoading(false);
          return;
        }
      }
      if (producto) {
        await productosService.update(producto.id, data);
        toast.success("Producto actualizado");
      } else {
        const creado = await productosService.create(data);
        toast.success(`Producto «${creado?.nombre || data.nombre}» creado`);
        onSave(creado, imprimir);
        return;
      }
      onSave();
    } catch (error) {
      toast.error(mensajeError(error, "Error al guardar el producto"));
    } finally {
      setLoading(false);
    }
  };

  const simbolo = moneda === "usd" ? "US$" : "$";

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-2 sm:p-4">
      <div className="bg-white rounded-2xl w-full max-w-2xl lg:max-w-6xl shadow-xl max-h-[92vh] flex flex-col">
        <div className="px-4 sm:px-6 py-4 border-b border-gray-100 shrink-0">
          <h2 className="text-lg font-semibold text-gray-800">
            {producto ? "Editar producto" : "Nuevo producto"}
          </h2>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          {/* En pantallas anchas, dos columnas: a la izquierda los datos del
              producto y a la derecha precios e inventario (cada una con su desplazamiento) */}
          <div className="overflow-y-auto min-h-0 flex-1 lg:overflow-hidden lg:grid lg:grid-cols-2 lg:divide-x lg:divide-gray-100">
          <div className="px-4 sm:px-6 py-5 space-y-6 lg:overflow-y-auto">
            {/* 1. Información del producto */}
            <Seccion titulo="Información del producto">
              <div>
                <label htmlFor="prod-nombre" className={ETIQUETA}>Nombre *</label>
                <input
                  id="prod-nombre"
                  type="text"
                  required
                  value={form.nombre}
                  onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                  placeholder="ej.: Samsung Galaxy A15 128 GB"
                  className={CAMPO}
                />
              </div>
              <div>
                <label className={ETIQUETA}>Categoría *</label>
                <SelectorCategoria
                  categorias={categorias}
                  value={form.categoria_id}
                  onChange={(id) =>
                    setForm({
                      ...form,
                      categoria_id: id,
                      // En un producto nuevo, una categoría de celulares marca la casilla del IMEI
                      pide_imei: producto
                        ? form.pide_imei
                        : form.pide_imei || esCategoriaCelulares(categorias, id),
                    })
                  }
                />
              </div>
              {!form.tiene_variantes && (
                <div>
                  <label htmlFor="prod-codigo" className={ETIQUETA}>Código de barras</label>
                  <CampoCodigo
                    id="prod-codigo"
                    value={form.codigo_barras}
                    onChange={(v) => setForm({ ...form, codigo_barras: v })}
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Escaneá el código del empaque o escribilo. Si el producto no
                    tiene, generá uno interno (si lo dejás vacío, se genera al guardar).
                  </p>
                </div>
              )}
              <div>
                <label htmlFor="prod-desc" className={ETIQUETA}>Descripción</label>
                <textarea
                  id="prod-desc"
                  value={form.descripcion}
                  onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
                  rows={2}
                  className={`${CAMPO} resize-none`}
                />
              </div>
            </Seccion>

            {/* 2. Características */}
            <Seccion titulo="Características">
              <div className="border border-gray-200 rounded-lg divide-y divide-gray-100">
                <Opcion
                  id="tiene_variantes"
                  checked={form.tiene_variantes}
                  onChange={(e) => cambiarTieneVariantes(e.target.checked)}
                  titulo="Tiene variantes"
                  ayuda="Colores, capacidades o modelos. Cada variante tiene su código, precio y stock."
                />
                <Opcion
                  id="pide_imei"
                  checked={form.pide_imei}
                  onChange={(e) => setForm({ ...form, pide_imei: e.target.checked })}
                  titulo="Pedir el IMEI al venderlo"
                  ayuda="Para celulares: cada unidad se identifica por su IMEI."
                >
                  <p className="mt-2 ml-7 flex items-start gap-1.5 text-xs text-blue-800 bg-blue-50 rounded-md px-2 py-1.5">
                    <Info size={13} className="mt-0.5 shrink-0" />
                    En cada venta, el sistema pide un IMEI por unidad (si se venden
                    2, pide 2), lo valida y lo imprime en el ticket.
                  </p>
                </Opcion>
                <Opcion
                  id="sin_descuento_medio"
                  checked={form.sin_descuento_medio}
                  onChange={(e) => setForm({ ...form, sin_descuento_medio: e.target.checked })}
                  titulo="No aplica descuento por medio de pago"
                  ayuda="Por ejemplo, un producto en oferta: se cobra a precio de lista aunque paguen en efectivo o transferencia. Los recargos (tarjeta en cuotas) se cobran igual."
                />
              </div>
            </Seccion>

          </div>

          <div className="px-4 sm:px-6 pb-5 pt-0 lg:pt-5 space-y-6 lg:overflow-y-auto">
            {/* 3. Precios */}
            <Seccion
              titulo="Precios"
              accion={<SelectorMoneda moneda={moneda} onChange={setMoneda} />}
            >
              {!form.tiene_variantes && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={ETIQUETA}>Precio de costo ({simbolo}) *</label>
                    <InputPrecio
                      pesos={form.precio_costo}
                      onChange={(v) => setForm({ ...form, precio_costo: v })}
                      required
                      moneda={moneda}
                      key={moneda}
                      className={CAMPO}
                    />
                  </div>
                  <div>
                    <label className={ETIQUETA}>Precio de venta ({simbolo}) *</label>
                    <InputPrecio
                      pesos={form.precio_venta}
                      onChange={(v) => setForm({ ...form, precio_venta: v })}
                      required
                      moneda={moneda}
                      key={moneda}
                      className={CAMPO}
                    />
                  </div>
                  <AvisoMargen costo={form.precio_costo} venta={form.precio_venta} />
                </div>
              )}
              {form.tiene_variantes && (
                <div className="rounded-lg border border-gray-200 px-3 py-2.5 space-y-3">
                  <label htmlFor="precio_global" className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      id="precio_global"
                      checked={precioGlobal}
                      onChange={(e) => marcarPrecioGlobal(e.target.checked)}
                      className="w-4 h-4 shrink-0 text-blue-600"
                    />
                    <span className="text-sm font-medium text-gray-800">
                      Mismo precio para todas las variantes
                    </span>
                  </label>
                  {precioGlobal ? (
                    <div className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_auto] gap-3 items-start">
                      <div>
                        <label className={ETIQUETA}>Costo ({simbolo})</label>
                        <InputPrecio
                          pesos={precioCostoGlobal}
                          onChange={(v) => setPrecioCostoGlobal(v)}
                          moneda={moneda}
                          key={moneda}
                          className={CAMPO}
                        />
                      </div>
                      <div>
                        <label className={ETIQUETA}>Venta ({simbolo})</label>
                        <InputPrecio
                          pesos={precioVentaGlobal}
                          onChange={(v) => setPrecioVentaGlobal(v)}
                          moneda={moneda}
                          key={moneda}
                          className={CAMPO}
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <span className="hidden sm:block text-xs mb-1" aria-hidden="true">&nbsp;</span>
                        <button
                          type="button"
                          onClick={aplicarPrecioGlobal}
                          className="w-full sm:w-auto px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 transition whitespace-nowrap"
                        >
                          Aplicar
                        </button>
                      </div>
                      <div className="col-span-full -mt-1 empty:hidden">
                        <AvisoMargen costo={precioCostoGlobal} venta={precioVentaGlobal} />
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-gray-500">
                      Si no, el precio se carga en cada variante.
                    </p>
                  )}
                </div>
              )}
            </Seccion>

            {/* 4. Inventario */}
            <Seccion
              titulo={form.tiene_variantes ? "Variantes e inventario" : "Inventario"}
              accion={
                form.tiene_variantes && (
                  <button
                    type="button"
                    onClick={addVariante}
                    className="inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-700"
                  >
                    <PlusCircle size={16} /> Agregar variante
                  </button>
                )
              }
            >
              {!form.tiene_variantes && (
                <StockPorSucursal
                  stock={form.stock_sucursal}
                  minimo={form.stock_minimo_sucursal}
                  onStock={(suc, v) =>
                    setForm({ ...form, stock_sucursal: { ...form.stock_sucursal, [suc]: v } })
                  }
                  onMinimo={(suc, v) =>
                    setForm({
                      ...form,
                      stock_minimo_sucursal: { ...form.stock_minimo_sucursal, [suc]: v },
                    })
                  }
                  stockSoloLectura={!!producto}
                  soloMinimo={sinStockInicial && !producto}
                />
              )}
              {form.tiene_variantes &&
                form.variantes.map((v, i) => (
                  <VarianteForm
                    key={i}
                    variante={v}
                    index={i}
                    onChange={handleVarianteChange}
                    onRemove={() => removeVariante(i)}
                    precioGlobal={precioGlobal}
                    moneda={moneda}
                    soloMinimo={sinStockInicial}
                  />
                ))}
              {form.tiene_variantes && form.variantes.length === 0 && (
                <button
                  type="button"
                  onClick={addVariante}
                  className="w-full py-4 border border-dashed border-gray-300 rounded-lg text-sm text-gray-500 hover:bg-gray-50 transition"
                >
                  Todavía no hay variantes. Agregá la primera.
                </button>
              )}
            </Seccion>
          </div>
          </div>

          {/* Pie fijo: siempre visible aunque el formulario tenga desplazamiento */}
          <div className="flex flex-wrap gap-3 lg:justify-end px-4 sm:px-6 py-3 border-t border-gray-100 bg-white rounded-b-2xl shrink-0">
            <button data-cerrar
              type="button"
              onClick={onClose}
              className="flex-1 lg:flex-none lg:w-44 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm hover:bg-gray-50 transition"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 lg:flex-none lg:w-44 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:bg-blue-400 transition"
            >
              {loading ? "Guardando..." : producto ? "Guardar" : "Crear"}
            </button>
            {!producto && permitirImprimir && (
              <button
                type="submit"
                data-imprimir="1"
                disabled={loading}
                className="basis-full lg:basis-auto lg:w-56 inline-flex items-center justify-center gap-1.5 py-2 bg-gray-800 text-white rounded-lg text-sm hover:bg-gray-900 disabled:bg-gray-500 transition"
              >
                <Printer size={16} /> Crear e imprimir etiquetas
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

// Acciones de un producto. Editar y desactivar, solo quien puede editar;
// ver el detalle e imprimir etiquetas, todos.
function accionesProducto({ producto, onEdit, onDelete, onToggleDetalle, expandido, onEtiquetas, puedeEditar = true }) {
  return [
    puedeEditar && {
      label: "Editar",
      icono: <Edit size={14} />,
      onClick: () => onEdit(producto),
    },
    onToggleDetalle && {
      label: producto.tiene_variantes
        ? expandido
          ? "Ocultar variantes"
          : "Ver variantes"
        : expandido
          ? "Ocultar detalle"
          : "Ver detalle",
      icono: <Eye size={14} />,
      onClick: onToggleDetalle,
    },
    onEtiquetas && {
      label: "Imprimir etiquetas",
      icono: <Printer size={14} />,
      onClick: () => onEtiquetas(producto),
    },
    puedeEditar && {
      label: producto.activo ? "Desactivar" : "Activar",
      icono: producto.activo ? <Trash2 size={14} /> : <ToggleLeft size={14} />,
      onClick: () => onDelete(producto.id),
      peligro: producto.activo,
    },
  ];
}

const thSub = "text-center px-4 py-2 text-xs font-medium text-gray-500";

// Stock general: suma de todas las sucursales (y de las variantes)
const stockTotalProducto = (p) =>
  SUCURSALES.reduce((a, s) => a + stockDeSucursal(p, s.value), 0);

// Sucursales donde el producto (o alguna variante) llegó a su mínimo
const sucursalesBajasProducto = (p) =>
  SUCURSALES.filter((s) => bajoEnSucursal(p, s.value));

function EstadoStock({ producto }) {
  const bajas = sucursalesBajasProducto(producto);
  if (bajas.length === 0)
    return (
      <span className="px-2 py-1 rounded-lg text-xs font-medium bg-green-100 text-green-700">OK</span>
    );
  return (
    <span
      title="Stock en el mínimo o por debajo: hay que reponer"
      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-red-100 text-red-700 whitespace-nowrap"
    >
      <AlertTriangle size={11} /> Bajo en {bajas.map((b) => b.label.replace("Sucursal ", "S")).join(" y ")}
    </span>
  );
}

function MinimosSucursal({ item }) {
  return (
    <span className="text-xs text-gray-500 whitespace-nowrap">
      {SUCURSALES.map((s, i) => (
        <span key={s.value}>
          {i > 0 && " · "}S{i + 1}: {minimoEn(item, s.value)}
        </span>
      ))}
    </span>
  );
}

function FilaProducto({ producto, categorias, onEdit, onDelete, onEtiquetas, puedeEditar, variantesResaltadas = [] }) {
  // Si la búsqueda encontró una variante (por nombre o código), la fila se abre
  // sola; el usuario la puede cerrar igual
  const [abiertoManual, setAbiertoManual] = useState(null);
  const expandido = abiertoManual ?? variantesResaltadas.length > 0;
  const getNombreCategoria = (id) =>
    categorias.find((c) => c.id === id)?.nombre || "-";
  const toggle = () => setAbiertoManual(!expandido);

  return (
    <>
      <tr className="hover:bg-gray-50 transition-[background-color]">
        <td className="px-6 py-4">
          <div className="flex items-center gap-2">
            <p className="font-medium text-gray-800">{producto.nombre}</p>
            {producto.tiene_variantes && (
              <button
                type="button"
                onClick={toggle}
                className="px-1.5 py-0.5 bg-blue-50 text-blue-600 text-xs rounded-md whitespace-nowrap hover:bg-blue-100"
              >
                {producto.variantes.length} variantes
              </button>
            )}
            {producto.precio_en_usd && (
              <span
                title="Precio en dólares: se actualiza con el dólar"
                className="px-1.5 py-0.5 bg-green-50 text-green-700 text-xs rounded-md whitespace-nowrap"
              >
                US$
              </span>
            )}
            {!producto.activo && (
              <span className="px-1.5 py-0.5 bg-red-100 text-red-600 text-xs rounded-md">
                Inactivo
              </span>
            )}
          </div>
        </td>
        <td className="px-6 py-4 text-sm text-gray-600">
          {getNombreCategoria(producto.categoria_id)}
        </td>
        <td className="col-num px-6 py-4 text-sm text-gray-700 whitespace-nowrap">
          {producto.tiene_variantes
            ? `Desde ${formatCurrency(Math.min(...producto.variantes.map((v) => v.precio_venta)))}`
            : formatCurrency(producto.precio_venta)}
          {/* El equivalente en dólares va debajo: así los precios encolumnan */}
          <PrecioUSD
            className="block"
            prefijo={producto.precio_en_usd ? "=" : "≈"}
            pesos={
              producto.tiene_variantes
                ? Math.min(...producto.variantes.map((v) => v.precio_venta))
                : producto.precio_venta
            }
          />
        </td>
        <td className="col-num px-6 py-4">
          <button
            type="button"
            onClick={toggle}
            title="Ver el stock de cada sucursal"
            className="text-sm font-semibold text-gray-800 hover:text-blue-700"
          >
            {stockTotalProducto(producto)}
          </button>
        </td>
        <td className="col-centro px-6 py-4">
          <EstadoStock producto={producto} />
        </td>
        <td className="col-centro px-6 py-4 text-sm text-gray-600 whitespace-nowrap">
          {formatDate(producto.fecha_modificacion || producto.fecha_creacion)}
          {(producto.fecha_modificacion || producto.fecha_creacion) && (
            <span className="block text-xs text-gray-400">
              {new Date(producto.fecha_modificacion || producto.fecha_creacion).toLocaleTimeString("es-AR", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}
        </td>
        <td className="col-acc px-6 py-4 ">
          <div className="flex items-center justify-center gap-1">
            <button type="button"
              onClick={toggle}
              className="p-1 text-gray-500 hover:text-blue-600 transition"
              title={expandido ? "Contraer" : "Expandir"}
            >
              {expandido ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            <MenuAcciones
              acciones={accionesProducto({
                producto,
                onEdit,
                onDelete,
                onToggleDetalle: toggle,
                expandido,
                onEtiquetas,
                puedeEditar,
              })}
            />
          </div>
        </td>
      </tr>

      {/* Fila expandida */}
      {expandido && (
        <tr>
          <td colSpan={7} className="px-6 pb-4 bg-gray-50">
            <div className="rounded-xl border border-gray-200 overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-gray-100">
                  <tr>
                    {producto.tiene_variantes ? (
                      <th className={thSub}>Variante</th>
                    ) : (
                      <th className={thSub}>Descripción</th>
                    )}
                    <th className={thSub}>Cód. Barras</th>
                    <th className={thSub}>P. Costo</th>
                    <th className={thSub}>P. Venta</th>
                    <th className={thSub}>Sucursal</th>
                    <th className={thSub}>Stock</th>
                    <th className={thSub}>Stock mínimo</th>
                  </tr>
                </thead>
                {(producto.tiene_variantes ? producto.variantes : [producto]).map((item, i) => (
                  <tbody
                    key={i}
                    className={`border-t border-gray-200 first-of-type:border-t-0 ${
                      producto.tiene_variantes && variantesResaltadas.includes(item.nombre) ? "bg-yellow-50" : "bg-white"
                    }`}
                  >
                    {SUCURSALES.map((suc, j) => (
                      <tr key={suc.value} className={j > 0 ? "border-t border-gray-100" : ""}>
                        {j === 0 && (
                          <>
                            <td rowSpan={SUCURSALES.length} className="px-4 py-2 align-middle">
                              {producto.tiene_variantes ? (
                                <span className="font-medium text-gray-700">{item.nombre}</span>
                              ) : (
                                <span className="text-gray-600">{item.descripcion || "-"}</span>
                              )}
                            </td>
                            <td rowSpan={SUCURSALES.length} className="col-centro px-4 py-2 text-gray-500 text-xs align-middle">
                              {item.codigo_barras || "-"}
                            </td>
                            {/* Costo y venta con el mismo formato (pesos y debajo
                                dólares): quedan a la misma altura */}
                            <td rowSpan={SUCURSALES.length} className="col-num px-4 py-2 text-gray-600 align-middle whitespace-nowrap">
                              {formatCurrency(item.precio_costo)}
                              <PrecioUSD pesos={item.precio_costo} prefijo={producto.precio_en_usd ? "=" : "≈"} className="block" />
                            </td>
                            <td rowSpan={SUCURSALES.length} className="col-num px-4 py-2 text-gray-800 font-medium align-middle whitespace-nowrap">
                              {formatCurrency(item.precio_venta)}
                              <PrecioUSD pesos={item.precio_venta} prefijo={producto.precio_en_usd ? "=" : "≈"} className="block" />
                            </td>
                          </>
                        )}
                        <td className="celda-sub px-4 py-2 text-gray-700 whitespace-nowrap border-l border-gray-100">
                          {suc.label}
                        </td>
                        <td className="col-num px-4 py-2">
                          <CeldaStock producto={item} sucursal={suc.value} />
                        </td>
                        <td className="col-num px-4 py-2 text-gray-500">
                          {minimoEn(item, suc.value)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function CategoriaModal({ categoria, onClose, onSave }) {
  const [form, setForm] = useState({
    nombre: categoria?.nombre || "",
    descripcion: categoria?.descripcion || "",
  });
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const data = {
        nombre: form.nombre,
        descripcion: form.descripcion || null,
      };
      if (categoria) {
        await categoriasService.update(categoria.id, data);
        toast.success("Categoría actualizada");
      } else {
        await categoriasService.create(data);
        toast.success("Categoría creada");
      }
      onSave();
    } catch (error) {
      toast.error(mensajeError(error, "Error al guardar la categoría"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl">
        <div className="p-6 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-800">
            {categoria ? "Editar Categoría" : "Nueva Categoría"}
          </h2>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Nombre *
            </label>
            <input
              type="text"
              required
              value={form.nombre}
              onChange={(e) => setForm({ ...form, nombre: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Descripción
            </label>
            <textarea
              value={form.descripcion}
              onChange={(e) =>
                setForm({ ...form, descripcion: e.target.value })
              }
              rows={3}
              className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
            />
          </div>
          <div className="flex gap-3 pt-2">
            <button data-cerrar
              type="button"
              onClick={onClose}
              className="flex-1 py-2 border border-gray-300 text-gray-700 rounded-xl text-sm hover:bg-gray-50 transition"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2 bg-blue-600 text-white rounded-xl text-sm hover:bg-blue-700 disabled:bg-blue-400 transition"
            >
              {loading ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function GestionCategorias({ onCambio }) {
  const [categorias, setCategorias] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [selectedCategoria, setSelectedCategoria] = useState(null);
  const [filtroEstado, setFiltroEstado] = useState("");
  const [busqueda, setBusqueda] = useState("");

  const filtered = categorias.filter((c) => {
    if (busqueda && !c.nombre.toLowerCase().includes(busqueda.toLowerCase()))
      return false;
    if (filtroEstado === "activo" && !c.activo) return false;
    if (filtroEstado === "inactivo" && c.activo) return false;
    return true;
  });

  const fetchCategorias = async () => {
    try {
      const data = await categoriasService.getAll();
      setCategorias(data);
      // Avisa a la pantalla de Productos para que el modal de producto
      // vea siempre las categorías actuales.
      onCambio?.(data);
    } catch (error) {
      toast.error("Error al cargar categorías");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCategorias();
  }, []);


  const handleToggle = async (categoria) => {
    const accion = categoria.activo ? "desactivar" : "activar";
    if (
      !(await confirmar({
        mensaje: `¿Estás seguro de que querés ${accion} la categoría ${categoria.nombre}?`,
        textoConfirmar: `Sí, ${accion}`,
        peligro: accion === "desactivar",
      }))
    )
      return;
    try {
      await categoriasService.delete(categoria.id);
      toast.success(
        `Categoría ${accion === "desactivar" ? "desactivada" : "activada"}`,
      );
      fetchCategorias();
    } catch (error) {
      toast.error("Error al actualizar");
    }
  };


  const accionesCategoria = (categoria) => [
    {
      label: "Editar",
      icono: <Edit size={14} />,
      onClick: () => {
        setSelectedCategoria(categoria);
        setShowModal(true);
      },
    },
    {
      label: categoria.activo ? "Desactivar" : "Activar",
      icono: categoria.activo ? <Trash2 size={14} /> : <ToggleLeft size={14} />,
      onClick: () => handleToggle(categoria),
      peligro: categoria.activo,
    },
  ];

  const tabla = useTabla(filtered, {
    porPagina: 20,
    ordenInicial: { campo: "nombre", dir: "asc" },
  });

  return (
    <div className="space-y-6">
      <EncabezadoPagina titulo="Categorías" subtitulo={`${categorias.length} categorías registradas`}>
        <button type="button"
          onClick={() => {
            setSelectedCategoria(null);
            setShowModal(true);
          }}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition text-sm font-medium"
        >
          <Plus size={18} />
          Nueva Categoría
        </button>
      </EncabezadoPagina>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-48">
          <Search
            size={18}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
          />
          <input
            type="text"
            placeholder="Buscar categoría..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <select
          value={filtroEstado}
          onChange={(e) => setFiltroEstado(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="">Todos</option>
          <option value="activo">Activos</option>
          <option value="inactivo">Inactivos</option>
        </select>
      </div>

      {loading ? (
        <div className="text-center py-12 text-gray-500">Cargando...</div>
      ) : categorias.length === 0 ? (
        <div className="text-center py-12">
          <Tag size={48} className="mx-auto text-gray-300 mb-3" />
          <p className="text-gray-500">No hay categorías registradas</p>
        </div>
      ) : (
        <>
          {/* Desktop */}
          <div className="hidden md:block bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  <ThOrdenable campo="nombre" tabla={tabla} align="center" className="px-6 py-3">Nombre</ThOrdenable>
                  <ThOrdenable campo="descripcion" tabla={tabla} align="center" className="px-6 py-3">Descripción</ThOrdenable>
                  <th className="text-center px-6 py-3 text-xs font-medium text-gray-500 uppercase">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {tabla.filas.map((categoria) => (
                  <tr
                    key={categoria.id}
                    className="hover:bg-gray-50 transition-[background-color]"
                  >
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 bg-purple-100 rounded-lg flex items-center justify-center">
                          <Tag size={14} className="text-purple-600" />
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-gray-800">
                            {categoria.nombre}
                          </span>
                          {!categoria.activo && (
                            <span className="px-1.5 py-0.5 bg-red-100 text-red-600 text-xs rounded-md">
                              Inactiva
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      {categoria.descripcion || "-"}
                    </td>
                    <td className="col-acc px-6 py-4 ">
                      <MenuAcciones acciones={accionesCategoria(categoria)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile */}
          <div className="md:hidden space-y-3">
            {tabla.filas.map((categoria) => (
              <div
                key={categoria.id}
                className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 bg-purple-100 rounded-xl flex items-center justify-center shrink-0">
                      <Tag size={16} className="text-purple-600" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-medium text-gray-800">
                          {categoria.nombre}
                        </p>
                        {!categoria.activo && (
                          <span className="px-1.5 py-0.5 bg-red-100 text-red-600 text-xs rounded-md">
                            Inactiva
                          </span>
                        )}
                      </div>
                      {categoria.descripcion && (
                        <p className="text-xs text-gray-500">
                          {categoria.descripcion}
                        </p>
                      )}
                    </div>
                  </div>
                  <MenuAcciones acciones={accionesCategoria(categoria)} />
                </div>
              </div>
            ))}
          </div>

          <Paginacion nombre={["categoría", "categorías"]}
            total={tabla.total}
            porPagina={tabla.porPagina}
            paginaActual={tabla.pagina}
            onChange={tabla.setPagina}
          />
        </>
      )}

      {showModal && (
        <CategoriaModal
          categoria={selectedCategoria}
          categorias={categorias}
          onClose={() => setShowModal(false)}
          onSave={() => {
            setShowModal(false);
            fetchCategorias();
          }}
        />
      )}
    </div>
  );
}

// Códigos de barras repetidos: cada uno con los productos o variantes que lo
// usan, para editarlos y dejar un código distinto en cada uno
function CodigosRepetidosModal({ repetidos, onClose, onEditar }) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-xl" role="dialog" aria-labelledby="titulo-repetidos">
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-gray-100">
          <div>
            <h2 id="titulo-repetidos" className="text-lg font-semibold text-gray-800">Códigos de barras repetidos</h2>
            <p className="text-sm text-gray-500">
              Editá el producto o la variante que tenga el código equivocado y cargale el suyo (o dejalo vacío y se genera uno interno).
            </p>
          </div>
          <button type="button" data-cerrar onClick={onClose} aria-label="Cerrar" className="p-2 hover:bg-gray-100 rounded-lg">
            <X size={18} className="text-gray-500" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {repetidos.map((g) => (
            <div key={g.codigo} className="rounded-xl border border-gray-200">
              <p className="px-4 py-2 bg-gray-50 rounded-t-xl text-sm font-mono text-gray-800">{g.codigo}</p>
              <ul className="divide-y divide-gray-100">
                {g.usos.map((u, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                    <span className="text-gray-700">
                      {u.nombre}
                      {u.variante && <span className="text-gray-500"> — {u.variante}</span>}
                      {!u.activo && <span className="text-xs text-gray-400"> (desactivado)</span>}
                    </span>
                    <button
                      type="button"
                      onClick={() => onEditar(u.producto_id)}
                      className="shrink-0 inline-flex items-center gap-1 text-xs text-blue-600 font-medium hover:underline"
                    >
                      <Edit size={13} /> Editar
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Productos() {
  // La vista sale de la dirección (?vista=...): la eligen el menú y las pestañas del módulo
  const [params] = useSearchParams();
  const tab = params.get("vista") === "categorias" ? "categorias" : "productos";
  const navigate = useNavigate();
  const { user } = useAuth();
  // Cajeros y vendedores consultan el stock; lo modifican depósito y administración
  const puedeEditar = user?.rol === "administrador" || user?.rol === "deposito";
  const [productos, setProductos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [selectedProducto, setSelectedProducto] = useState(null);
  const [etiquetasDe, setEtiquetasDe] = useState(null); // producto para imprimir etiquetas
  // Al volver a Productos, las categorías pudieron cambiar en la otra vista
  useEffect(() => {
    if (tab === "productos") categoriasService.getAll().then(setCategorias).catch(() => {});
  }, [tab]);

  const [filtros, setFiltros] = useState({
    nombre: "",
    categoria_id: "",
    precio_min: "",
    precio_max: "",
    stock: "",
    estado: "",
  });
  const [showFiltros, setShowFiltros] = useState(false);

  // Códigos de barras cargados en más de un producto (de antes del control)
  const [repetidos, setRepetidos] = useState([]);
  const [verRepetidos, setVerRepetidos] = useState(false);
  // Se vuelve a consultar cada vez que cambian los productos (por ejemplo, al corregir uno)
  useEffect(() => {
    if (!puedeEditar) return;
    productosService.codigosRepetidos().then(setRepetidos).catch(() => {});
  }, [puedeEditar, productos]);

  const fetchData = async () => {
    try {
      const [prods, cats] = await Promise.all([
        productosService.getAll(),
        categoriasService.getAll(),
      ]);
      setProductos(prods);
      setCategorias(cats);
    } catch (error) {
      toast.error("Error al cargar productos");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleDelete = async (id) => {
    const producto = productos.find((p) => p.id === id);
    const accion = producto?.activo ? "desactivar" : "activar";
    if (
      !(await confirmar({
        mensaje: `¿Estás seguro de que querés ${accion} el producto ${producto?.nombre || ""}?`,
        textoConfirmar: `Sí, ${accion}`,
        peligro: accion === "desactivar",
      }))
    )
      return;
    try {
      await productosService.delete(id);
      toast.success(
        `Producto ${accion === "desactivar" ? "desactivado" : "activado"}`,
      );
      fetchData();
    } catch (error) {
      toast.error("Error al actualizar producto");
    }
  };

  const limpiarFiltros = () =>
    setFiltros({
      nombre: "",
      categoria_id: "",
      precio_min: "",
      precio_max: "",
      stock: "",
      estado: "",
    });
  const filtrosActivos = Object.values(filtros).some((v) => v !== "");

  const getPrecioVenta = (producto) => {
    if (producto.tiene_variantes && producto.variantes.length > 0) {
      return Math.min(...producto.variantes.map((v) => v.precio_venta));
    }
    return producto.precio_venta || 0;
  };

  // Se puede filtrar por una o varias categorías
  const categoriasFiltro = filtros.categoria_id
    ? new Set(idsFiltro(filtros.categoria_id))
    : null;
  // Búsqueda por nombre o código de barras (del producto o de una variante):
  // si coincide una variante, esa fila se abre y la variante queda marcada
  const coincidencias = new Map();
  const filtered = productos.filter((p) => {
    if (filtros.nombre) {
      const variantes = buscarEnProducto(p, filtros.nombre);
      if (variantes === null) return false;
      coincidencias.set(p.id, variantes);
    }
    if (categoriasFiltro && !categoriasFiltro.has(p.categoria_id))
      return false;
    const precio = getPrecioVenta(p);
    if (filtros.precio_min && precio < parseFloat(filtros.precio_min))
      return false;
    if (filtros.precio_max && precio > parseFloat(filtros.precio_max))
      return false;
    if (filtros.stock === "con_stock") {
      const tieneStock = p.tiene_variantes
        ? p.variantes.some((v) => v.stock_actual > 0)
        : p.stock_actual > 0;
      if (!tieneStock) return false;
    }
    if (filtros.stock === "sin_stock") {
      const sinStock = p.tiene_variantes
        ? p.variantes.every((v) => v.stock_actual === 0)
        : p.stock_actual === 0;
      if (!sinStock) return false;
    }
    if (filtros.stock === "bajo" && sucursalesBajasProducto(p).length === 0) return false;
    if (filtros.estado === "activo" && !p.activo) return false;
    if (filtros.estado === "inactivo" && p.activo) return false;
    return true;
  });

  const productosBajos = productos.filter(
    (p) => p.activo !== false && sucursalesBajasProducto(p).length > 0,
  );

  const handleExportar = () => {
    if (filtered.length === 0) {
      toast.error("No hay productos para exportar");
      return;
    }
    exportarListaPrecios(filtered, categorias);
    toast.success(`Lista de precios exportada (${filtered.length} productos)`);
  };

  const nombreCategoria = (id) =>
    categorias.find((c) => c.id === id)?.nombre || "";
  // Al entrar, primero lo último que se modificó (edición, ingreso, ajuste o remito)
  const fechaModificacion = (p) => {
    const f = p.fecha_modificacion || p.fecha_creacion;
    return f ? new Date(f).getTime() : null;
  };

  const tabla = useTabla(filtered, {
    porPagina: 20,
    ordenInicial: { campo: "fecha_modificacion", dir: "desc" },
    accessors: {
      fecha_modificacion: fechaModificacion,
      categoria: (p) => nombreCategoria(p.categoria_id),
      precio: getPrecioVenta,
      stock_total: stockTotalProducto,
      estado_stock: (p) => (sucursalesBajasProducto(p).length ? 0 : 1),
    },
  });
  const productosPaginados = tabla.filas;

  return (
    <div className="space-y-6">
      {tab === "categorias" ? (
        <GestionCategorias onCambio={setCategorias} />
      ) : (
        <div className="space-y-6">
          <EncabezadoPagina
            titulo="Productos y stock"
            subtitulo={`${productos.length} productos · stock total de las dos sucursales (tocá el número para ver cada sucursal)`}
          >
              <button type="button"
                onClick={handleExportar}
                className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-xl hover:bg-green-700 transition text-sm font-medium"
              >
                <Download size={18} />
                Exportar lista
              </button>
              {puedeEditar && (
                <>
                  <button type="button"
                    onClick={() => navigate("/compras?nuevo=1")}
                    className="flex items-center gap-2 px-4 py-2 border border-blue-600 text-blue-700 bg-white rounded-xl hover:bg-blue-50 transition text-sm font-medium"
                  >
                    <PackagePlus size={18} />
                    Ingreso de mercadería
                  </button>
                  <button type="button"
                    onClick={() => {
                      setSelectedProducto(null);
                      setShowModal(true);
                    }}
                    className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition text-sm font-medium"
                  >
                    <Plus size={18} />
                    Nuevo producto
                  </button>
                </>
              )}
          </EncabezadoPagina>

          {/* Aviso de códigos de barras repetidos */}
          {repetidos.length > 0 && (
            <button
              type="button"
              onClick={() => setVerRepetidos(true)}
              className="w-full text-left bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center gap-3 hover:bg-amber-100/60 transition"
            >
              <ScanBarcode size={20} className="text-amber-600 shrink-0" />
              <span className="text-sm text-amber-800">
                <span className="font-semibold">
                  {repetidos.length} {repetidos.length === 1 ? "código de barras repetido" : "códigos de barras repetidos"}
                </span>{" "}
                en más de un producto: al escanear puede elegirse el equivocado. Tocá acá para verlos y corregirlos.
              </span>
            </button>
          )}

          {/* Aviso de stock bajo */}
          {productosBajos.length > 0 && (
            <button
              type="button"
              onClick={() => setFiltros({ ...filtros, stock: filtros.stock === "bajo" ? "" : "bajo" })}
              className="w-full text-left bg-red-50 border border-red-200 rounded-2xl p-4 flex items-center gap-3 hover:bg-red-100/60 transition"
            >
              <AlertTriangle size={20} className="text-red-500 shrink-0" />
              <span className="text-sm text-red-700">
                <span className="font-semibold">
                  {productosBajos.length} {productosBajos.length === 1 ? "producto" : "productos"}
                </span>{" "}
                con stock en el mínimo o por debajo.{" "}
                <span className="underline">
                  {filtros.stock === "bajo" ? "Ver todos" : "Ver solo esos"}
                </span>
              </span>
            </button>
          )}

          {/* Filtros */}
          <div className="space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search
                  size={18}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
                />
                <input
                  type="text"
                  placeholder="Buscar por nombre o código de barras (se puede escanear)..."
                  aria-label="Buscar productos"
                  value={filtros.nombre}
                  onKeyDown={seleccionarAlEscanear}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    setFiltros({ ...filtros, nombre: e.target.value })
                  }
                  className="w-full pl-10 pr-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <button type="button"
                onClick={() => setShowFiltros(!showFiltros)}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium border transition ${
                  filtrosActivos
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"
                }`}
              >
                <Filter size={16} />
                Filtros{" "}
                {filtrosActivos &&
                  `(${Object.values(filtros).filter((v) => v !== "").length})`}
              </button>
              {filtrosActivos && (
                <button type="button"
                  onClick={limpiarFiltros}
                  className="px-4 py-2 rounded-xl text-sm text-red-600 border border-red-200 hover:bg-red-50 transition"
                >
                  Limpiar
                </button>
              )}
            </div>

            {showFiltros && (
              <div className="bg-white border border-gray-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Categorías
                  </label>
                  <FiltroCategorias
                    categorias={categorias}
                    value={filtros.categoria_id}
                    onChange={(v) => setFiltros({ ...filtros, categoria_id: v })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Precio mínimo
                  </label>
                  <InputNumero
                    value={filtros.precio_min}
                    onChange={(v) =>
                      setFiltros({ ...filtros, precio_min: v })}
                    placeholder="$ 0"
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Precio máximo
                  </label>
                  <InputNumero
                    value={filtros.precio_max}
                    onChange={(v) =>
                      setFiltros({ ...filtros, precio_max: v })}
                    placeholder="$ 0"
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Stock
                  </label>
                  <select
                    value={filtros.stock}
                    onChange={(e) =>
                      setFiltros({ ...filtros, stock: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Todos</option>
                    <option value="con_stock">Con stock</option>
                    <option value="sin_stock">Sin stock</option>
                    <option value="bajo">En el mínimo o por debajo</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Estado
                  </label>
                  <select
                    value={filtros.estado}
                    onChange={(e) =>
                      setFiltros({ ...filtros, estado: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Todos</option>
                    <option value="activo">Activos</option>
                    <option value="inactivo">Inactivos</option>
                  </select>
                </div>
              </div>
            )}

            {filtrosActivos && (
              <div className="bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 flex items-center justify-between">
                <span className="text-sm text-blue-700">
                  {filtered.length === 1 ? "1 producto encontrado" : `${filtered.length} productos encontrados`}
                </span>
                <button type="button"
                  onClick={handleExportar}
                  className="flex items-center gap-1 text-sm text-blue-700 font-medium hover:text-blue-900"
                >
                  <Download size={14} />{" "}
                  {filtered.length === 1 ? "Exportar este producto" : `Exportar estos ${filtered.length} productos`}
                </button>
              </div>
            )}
          </div>

          {loading ? (
            <div className="text-center py-12 text-gray-500">Cargando...</div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-12">
              <Package size={48} className="mx-auto text-gray-300 mb-3" />
              <p className="text-gray-500">No se encontraron productos</p>
            </div>
          ) : (
            <>
              <div className="hidden md:block bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <table className="w-full">
                  <thead className="bg-gray-50 border-b border-gray-100">
                    <tr>
                      <ThOrdenable campo="nombre" tabla={tabla} align="center" className="px-6 py-3">Producto</ThOrdenable>
                      <ThOrdenable campo="categoria" tabla={tabla} align="center" className="px-6 py-3">Categoría</ThOrdenable>
                      <ThOrdenable campo="precio" tabla={tabla} align="center" className="px-6 py-3">Precio Venta</ThOrdenable>
                      <ThOrdenable campo="stock_total" tabla={tabla} align="center" className="px-6 py-3">Stock total</ThOrdenable>
                      <ThOrdenable campo="estado_stock" tabla={tabla} align="center" className="px-6 py-3">Estado</ThOrdenable>
                      <ThOrdenable campo="fecha_modificacion" tabla={tabla} align="center" className="px-6 py-3">Modificado</ThOrdenable>
                      <th className="text-center px-6 py-3 text-xs font-medium text-gray-500 uppercase">
                        Acciones
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {productosPaginados.map((producto) => (
                      <FilaProducto
                        key={producto.id}
                        producto={producto}
                        variantesResaltadas={coincidencias.get(producto.id) || []}
                        categorias={categorias}
                        onEdit={(p) => {
                          setSelectedProducto(p);
                          setShowModal(true);
                        }}
                        onDelete={handleDelete}
                        onEtiquetas={setEtiquetasDe}
                        puedeEditar={puedeEditar}
                      />
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden space-y-3">
                {productosPaginados.map((producto) => (
                  <div
                    key={producto.id}
                    className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-purple-100 rounded-xl flex items-center justify-center">
                          <Package size={18} className="text-purple-600" />
                        </div>
                        <div>
                          <p className="font-medium text-gray-800">
                            {producto.nombre}
                          </p>
                          {!producto.activo && (
                            <span className="px-1.5 py-0.5 bg-red-100 text-red-600 text-xs rounded-md">
                              Inactivo
                            </span>
                          )}
                          <p className="text-xs text-gray-500">
                            {categorias.find(
                              (c) => c.id === producto.categoria_id,
                            )?.nombre || "-"}
                          </p>
                          {(producto.fecha_modificacion || producto.fecha_creacion) && (
                            <p className="text-xs text-gray-500">
                              Modificado: {formatDate(producto.fecha_modificacion || producto.fecha_creacion)}
                            </p>
                          )}
                        </div>
                      </div>
                      <MenuAcciones
                        acciones={accionesProducto({
                          producto,
                          onEdit: (p) => {
                            setSelectedProducto(p);
                            setShowModal(true);
                          },
                          onDelete: handleDelete,
                          onEtiquetas: setEtiquetasDe,
                          puedeEditar,
                        })}
                      />
                    </div>
                    {producto.tiene_variantes ? (
                      <div className="mt-2 space-y-1">
                        {producto.variantes.map((v, i) => (
                          <div
                            key={i}
                            className="flex justify-between items-center gap-2 text-xs text-gray-600 bg-gray-50 px-3 py-1.5 rounded-lg"
                          >
                            <span>{v.nombre}</span>
                            <div className="flex flex-col items-end">
                              <span className="font-medium">
                                {formatCurrency(v.precio_venta)}
                              </span>
                              <StockDesglose item={v} />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between mt-3">
                        <span className="text-sm font-medium text-gray-700">
                          {formatCurrency(producto.precio_venta)}
                        </span>
                        <StockDesglose item={producto} />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <Paginacion nombre={["producto", "productos"]}
                total={tabla.total}
                porPagina={tabla.porPagina}
                paginaActual={tabla.pagina}
                onChange={tabla.setPagina}
              />
            </>
          )}

          {showModal && (
            <ProductoModal
              producto={selectedProducto}
              categorias={categorias}
              permitirImprimir
              onClose={() => setShowModal(false)}
              onSave={(creado, imprimir) => {
                setShowModal(false);
                fetchData();
                if (imprimir && creado) setEtiquetasDe(creado);
              }}
            />
          )}

          {etiquetasDe && (
            <EtiquetasModal producto={etiquetasDe} onClose={() => setEtiquetasDe(null)} />
          )}

          {verRepetidos && !showModal && (
            <CodigosRepetidosModal
              repetidos={repetidos}
              onClose={() => setVerRepetidos(false)}
              onEditar={(id) => {
                const p = productos.find((x) => x.id === id);
                if (!p) return toast.error("No se encontró el producto");
                setSelectedProducto(p);
                setShowModal(true);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
