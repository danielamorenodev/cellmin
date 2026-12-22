import { useState, useEffect, useRef } from "react";
import InputNumero from "../components/ui/InputNumero";
import SelectorProducto from "../components/ui/SelectorProducto";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Eye,
  Plus,
  RefreshCw,
  Search,
  StickyNote,
  X,
} from "lucide-react";
import MenuAcciones from "../components/ui/MenuAcciones";
import { stockService } from "../services/stock.service";
import { productosService } from "../services/productos.service";
import toast from "react-hot-toast";
import AvisoRango from "../components/ui/AvisoRango";
import { confirmar } from "../utils/confirmar";
import {
  SUCURSALES,
  formatDateTime,
  nombreSucursal,
  MOTIVOS_STOCK,
  stockEn, mensajeError, fechaLocal, buscarEnProducto, seleccionarAlEscanear } from "../utils/helpers";
import { useSucursales } from "../hooks/useSucursales";
import Paginacion from "../components/ui/Paginacion";
import ThOrdenable from "../components/ui/ThOrdenable";
import { useTabla } from "../hooks/useTabla";
import { useAuth } from "../context/AuthContext";

function MovimientoModal({ onClose, onSave, productoInicial = null, sucursalInicial = "" }) {
  const [productos, setProductos] = useState([]);
  const { opciones: sucursalesOpc, unica: sucursalUnica } = useSucursales();
  const [form, setForm] = useState({
    sucursal: sucursalUnica || sucursalInicial || "",
    producto_id: productoInicial?.id || "",
    variante_nombre: "",
    tipo: "entrada",
    cantidad: 1,
    motivo: "ajuste_manual",
    notas: "",
  });
  const [productoSeleccionado, setProductoSeleccionado] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    productosService.getAll().then((lista) => {
      setProductos(lista);
      if (productoInicial) {
        setProductoSeleccionado(lista.find((p) => p.id === productoInicial.id));
      }
    });
  }, []);

  const varianteSel = productoSeleccionado?.variantes?.find(
    (v) => v.nombre === form.variante_nombre,
  );
  const itemStock = productoSeleccionado?.tiene_variantes
    ? varianteSel
    : productoSeleccionado;
  const stockDisponible = itemStock ? stockEn(itemStock, form.sucursal) : 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.sucursal) {
      toast.error("Elegí la sucursal del movimiento");
      return;
    }
    if (!productoSeleccionado) {
      toast.error("Elegí el producto");
      return;
    }
    if (productoSeleccionado.tiene_variantes && !form.variante_nombre) {
      toast.error("Elegí la variante");
      return;
    }
    const cantidad = parseInt(form.cantidad);
    if (form.tipo === "salida" && cantidad > stockDisponible) {
      toast.error(
        `Stock insuficiente en ${nombreSucursal(form.sucursal)}: hay ${stockDisponible}`,
      );
      return;
    }
    if (
      !(await confirmar({
        mensaje: `¿Estás seguro de que querés registrar ${form.tipo === "salida" ? "una salida" : form.tipo === "entrada" ? "una entrada" : "un ajuste"} de ${cantidad} ${cantidad === 1 ? "unidad" : "unidades"} en ${nombreSucursal(form.sucursal)}?`,
        textoConfirmar: "Sí, registrar",
      }))
    )
      return;
    setLoading(true);
    try {
      await stockService.crearMovimiento({
        ...form,
        cantidad: parseInt(form.cantidad),
        variante_nombre: form.variante_nombre || null,
      });
      toast.success("Movimiento registrado");
      onSave();
    } catch (error) {
      toast.error(
        mensajeError(error, "Error al registrar movimiento"),
      );
    } finally {
      setLoading(false);
    }
  };

  // Producto elegido: arriba del buscador en el celular; a la derecha en la computadora
  const elegido = (
    <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm">
      {productoSeleccionado ? (
        <>
          <p className="text-xs text-gray-500">Producto elegido</p>
          <p className="font-medium text-gray-800 break-words">{productoSeleccionado.nombre}</p>
          {productoSeleccionado.tiene_variantes && (
            <p className={`text-xs ${form.variante_nombre ? "text-gray-700" : "text-orange-700"}`}>
              {form.variante_nombre || "Elegí la variante en la lista"}
            </p>
          )}
        </>
      ) : (
        <p className="text-gray-600">Todavía no elegiste el producto: buscalo o escanealo.</p>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-5xl max-h-[92vh] shadow-xl flex flex-col">
        <div className="px-6 py-4 border-b border-gray-100 shrink-0">
          <h2 className="text-lg font-semibold text-gray-800">
            Nuevo Movimiento de Stock
          </h2>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          <div className="overflow-y-auto px-6 py-5 grid gap-5 lg:grid-cols-2 lg:items-start">
            <div className="space-y-4 lg:sticky lg:top-0">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Sucursal *
                </label>
                {sucursalUnica ? (
                  <div className="w-full px-3 py-2 border border-gray-200 bg-gray-50 rounded-xl text-sm text-gray-700">
                    {nombreSucursal(sucursalUnica)}
                  </div>
                ) : (
                  <select
                    required
                    value={form.sucursal}
                    onChange={(e) => setForm({ ...form, sucursal: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Seleccionar sucursal</option>
                    {sucursalesOpc.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="lg:hidden">{elegido}</div>
              <div>
                <p className="block text-sm font-medium text-gray-700 mb-1">Producto *</p>
                <SelectorProducto
                  productos={productos}
                  sucursal={form.sucursal || undefined}
                  elegido={form.producto_id ? { producto_id: form.producto_id, variante_nombre: form.variante_nombre } : null}
                  onElegir={(p, v) => {
                    setProductoSeleccionado(p);
                    setForm((f) => ({ ...f, producto_id: p.id, variante_nombre: v?.nombre || "" }));
                  }}
                />
              </div>
            </div>
            <div className="space-y-4">
              <div className="hidden lg:block">{elegido}</div>
              {itemStock && form.sucursal && (
                <p className="text-sm text-gray-600 bg-gray-50 rounded-xl px-3 py-2">
                  Stock actual en {nombreSucursal(form.sucursal)}:{" "}
                  <span className="font-semibold text-gray-800">
                    {stockDisponible}
                  </span>
                </p>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Tipo *
                  </label>
                  <select
                    value={form.tipo}
                    onChange={(e) => setForm({ ...form, tipo: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="entrada">Entrada (suma al stock)</option>
                    <option value="salida">Salida (resta al stock)</option>
                    <option value="ajuste">Ajuste (establece el stock)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Cantidad *
                  </label>
                  <InputNumero
                    value={form.cantidad}
                    onChange={(v) => setForm({ ...form, cantidad: v })}
                    decimales={0}
                    required
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Motivo *
                </label>
                <select
                  value={form.motivo}
                  onChange={(e) => setForm({ ...form, motivo: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ajuste_manual">Ajuste manual</option>
                  <option value="devolucion">Devolución</option>
                  <option value="perdida">Pérdida / Rotura</option>
                  <option value="inventario">Conteo de inventario</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Nota interna
                </label>
                <textarea
                  value={form.notas}
                  onChange={(e) => setForm({ ...form, notas: e.target.value })}
                  rows={2}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                />
              </div>
            </div>
          </div>
          <div className="flex gap-3 sm:justify-end px-6 py-3 border-t border-gray-100 shrink-0">
            <button data-cerrar
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none sm:w-40 py-2 border border-gray-300 text-gray-700 rounded-xl text-sm hover:bg-gray-50 transition"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 sm:flex-none sm:w-48 py-2 bg-blue-600 text-white rounded-xl text-sm hover:bg-blue-700 disabled:bg-blue-400 transition"
            >
              {loading ? "Guardando..." : "Registrar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Inventario → Movimientos: historial de entradas y salidas de stock y
// ajustes manuales (rotura, pérdida, conteo)
// Etiqueta de color del tipo de movimiento (entrada, salida o ajuste)
function TipoMovimiento({ tipo }) {
  const estilo =
    tipo === "entrada"
      ? "bg-green-100 text-green-700"
      : tipo === "salida"
        ? "bg-red-100 text-red-700"
        : "bg-yellow-100 text-yellow-700";
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium ${estilo}`}>
      {tipo === "entrada" ? (
        <ArrowUpCircle size={12} />
      ) : tipo === "salida" ? (
        <ArrowDownCircle size={12} />
      ) : (
        <RefreshCw size={12} />
      )}
      {tipo === "entrada" ? "Entrada" : tipo === "salida" ? "Salida" : "Ajuste"}
    </span>
  );
}

// Detalle de un movimiento de stock, con la nota interna completa
function DetalleMovimientoModal({ movimiento: m, producto, onClose }) {
  const filas = [
    ["Producto", `${producto?.nombre || "Producto eliminado"}${m.variante_nombre ? ` — ${m.variante_nombre}` : ""}`],
    ["Sucursal", nombreSucursal(m.sucursal || "sucursal_1")],
    ["Cantidad", m.cantidad],
    ["Motivo", MOTIVOS_STOCK[m.motivo] || m.motivo],
    ["Fecha", m.fecha ? formatDateTime(m.fecha) : "-"],
    ["Registrado por", m.usuario_nombre || "-"],
  ];
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl max-h-[90vh] flex flex-col" role="dialog" aria-labelledby="titulo-mov">
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <h2 id="titulo-mov" className="text-lg font-semibold text-gray-800">Movimiento de stock</h2>
            <TipoMovimiento tipo={m.tipo} />
          </div>
          <button type="button" data-cerrar onClick={onClose} aria-label="Cerrar" className="p-1 text-gray-400 hover:text-gray-600">
            <X size={20} />
          </button>
        </div>
        <div className="px-6 py-4 space-y-4 overflow-y-auto">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {filas.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-gray-500">{k}</dt>
                <dd className="text-gray-800 break-words">{v}</dd>
              </div>
            ))}
          </dl>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">Nota interna</p>
            {m.notas ? (
              <p className="text-sm text-gray-800 whitespace-pre-wrap break-words bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                {m.notas}
              </p>
            ) : (
              <p className="text-sm text-gray-400">Sin nota.</p>
            )}
          </div>
        </div>
        <div className="px-6 py-3 border-t border-gray-100 flex sm:justify-end">
          <button type="button" onClick={onClose} className="w-full sm:w-44 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm hover:bg-gray-50 transition">
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Stock() {
  const [productos, setProductos] = useState([]);
  const [movimientos, setMovimientos] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [detalleMov, setDetalleMov] = useState(null);
  const { user } = useAuth();
  const [productoMovimiento, setProductoMovimiento] = useState(null);
  const sucursal = "";
  const [filtrosMovimientos, setFiltrosMovimientos] = useState({
    busqueda: "",
    sucursal: "",
    tipo: "",
    motivo: "",
    fecha_desde: "",
    fecha_hasta: "",
  });

  const fetchData = async () => {
    try {
      const [prods, movs] = await Promise.all([
        stockService.getProductos(),
        stockService.getMovimientos(
          filtrosMovimientos.fecha_desde && filtrosMovimientos.fecha_hasta && filtrosMovimientos.fecha_hasta < filtrosMovimientos.fecha_desde
            ? {}
            : { desde: filtrosMovimientos.fecha_desde, hasta: filtrosMovimientos.fecha_hasta },
        ),
      ]);
      setProductos(prods);
      setMovimientos(movs);
    } catch {
      toast.error("Error al cargar los movimientos");
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Con fechas se consulta al servidor: así aparecen también los movimientos
  // más viejos que los últimos 2000
  const { fecha_desde: movDesde, fecha_hasta: movHasta } = filtrosMovimientos;
  const primeraConsulta = useRef(true);
  useEffect(() => {
    if (primeraConsulta.current) {
      primeraConsulta.current = false;
      return;
    }
    if (movDesde && movHasta && movHasta < movDesde) return;
    const t = setTimeout(() => {
      stockService
        .getMovimientos({ desde: movDesde, hasta: movHasta })
        .then(setMovimientos)
        .catch((e) => toast.error(mensajeError(e, "Error al buscar movimientos")));
    }, 300);
    return () => clearTimeout(t);
  }, [movDesde, movHasta]);

  const movimientosFiltrados = movimientos.filter((m) => {
    const producto = productos.find((p) => p.id === m.producto_id);
    // Por nombre del producto o de la variante, o por código de barras
    // (del producto o de la variante del movimiento)
    if (filtrosMovimientos.busqueda) {
      const variantes = producto ? buscarEnProducto(producto, filtrosMovimientos.busqueda) : null;
      const coincide =
        variantes !== null &&
        (variantes.length === 0 || !m.variante_nombre || variantes.includes(m.variante_nombre));
      if (!coincide) return false;
    }
    if (
      filtrosMovimientos.sucursal &&
      (m.sucursal || "sucursal_1") !== filtrosMovimientos.sucursal
    )
      return false;
    if (filtrosMovimientos.tipo && m.tipo !== filtrosMovimientos.tipo)
      return false;
    if (filtrosMovimientos.motivo && m.motivo !== filtrosMovimientos.motivo)
      return false;
    if (filtrosMovimientos.fecha_desde) {
      const desde = fechaLocal(filtrosMovimientos.fecha_desde);
      if (new Date(m.fecha) < desde) return false;
    }
    if (filtrosMovimientos.fecha_hasta) {
      const hasta = fechaLocal(filtrosMovimientos.fecha_hasta, true);
      if (new Date(m.fecha) > hasta) return false;
    }
    return true;
  });

  const tablaMov = useTabla(movimientosFiltrados, {
    porPagina: 20,
    ordenInicial: { campo: "fecha", dir: "desc" },
    accessors: {
      producto: (m) =>
        productos.find((p) => p.id === m.producto_id)?.nombre || "",
      fecha: (m) => (m.fecha ? new Date(m.fecha).getTime() : null),
      sucursal: (m) => nombreSucursal(m.sucursal || "sucursal_1"),
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Movimientos de stock</h1>
          <p className="text-gray-500 text-sm mt-1">
            Ingresos, ventas, remitos entre sucursales y ajustes, con quién y cuándo.
          </p>
        </div>
        {user?.rol !== "cajero" && user?.rol !== "vendedor" && (
          <button type="button"
            onClick={() => {
              setProductoMovimiento(null);
              setShowModal(true);
            }}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition text-sm font-medium"
          >
            <Plus size={18} />
            Ajuste de stock
          </button>
        )}
      </div>
          {/* Filtros */}
          <div className="barra-filtros flex flex-wrap gap-2">
            <div className="buscador relative flex-1 min-w-48">
              <Search
                size={18}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
              />
              <input
                type="text"
                placeholder="Buscar por producto o código de barras (se puede escanear)..."
                aria-label="Buscar movimientos por producto"
                value={filtrosMovimientos.busqueda}
                onKeyDown={seleccionarAlEscanear}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  setFiltrosMovimientos({
                    ...filtrosMovimientos,
                    busqueda: e.target.value,
                  })
                }
                className="w-full pl-10 pr-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <select
              value={filtrosMovimientos.sucursal}
              onChange={(e) =>
                setFiltrosMovimientos({
                  ...filtrosMovimientos,
                  sucursal: e.target.value,
                })
              }
              className="px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todas las sucursales</option>
              {SUCURSALES.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <select
              value={filtrosMovimientos.tipo}
              onChange={(e) =>
                setFiltrosMovimientos({
                  ...filtrosMovimientos,
                  tipo: e.target.value,
                })
              }
              className="px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todos los tipos</option>
              <option value="entrada">Entrada</option>
              <option value="salida">Salida</option>
              <option value="ajuste">Ajuste</option>
            </select>
            <select
              value={filtrosMovimientos.motivo}
              onChange={(e) =>
                setFiltrosMovimientos({
                  ...filtrosMovimientos,
                  motivo: e.target.value,
                })
              }
              className="px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todos los motivos</option>
              {Object.entries(MOTIVOS_STOCK).map(([k, t]) => (
                <option key={k} value={k}>
                  {t}
                </option>
              ))}
            </select>
            <input
              type="date"
              aria-label="Desde"
              max={filtrosMovimientos.fecha_hasta || undefined}
              value={filtrosMovimientos.fecha_desde}
              onChange={(e) =>
                setFiltrosMovimientos({
                  ...filtrosMovimientos,
                  fecha_desde: e.target.value,
                })
              }
              className="px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <input
              type="date"
              aria-label="Hasta"
              min={filtrosMovimientos.fecha_desde || undefined}
              value={filtrosMovimientos.fecha_hasta}
              onChange={(e) =>
                setFiltrosMovimientos({
                  ...filtrosMovimientos,
                  fecha_hasta: e.target.value,
                })
              }
              className="px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <AvisoRango desde={filtrosMovimientos.fecha_desde} hasta={filtrosMovimientos.fecha_hasta} className="basis-full" />
          </div>

          {/* Desktop */}
          <div className="hidden md:block bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  <ThOrdenable campo="tipo" tabla={tablaMov} className="px-6 py-3">Tipo</ThOrdenable>
                  <ThOrdenable campo="producto" tabla={tablaMov} className="px-6 py-3">Producto</ThOrdenable>
                  <ThOrdenable campo="sucursal" tabla={tablaMov} className="px-6 py-3">Sucursal</ThOrdenable>
                  <ThOrdenable campo="cantidad" tabla={tablaMov} className="px-6 py-3">Cantidad</ThOrdenable>
                  <ThOrdenable campo="motivo" tabla={tablaMov} className="px-6 py-3">Motivo</ThOrdenable>
                  <ThOrdenable campo="fecha" tabla={tablaMov} className="px-6 py-3">Fecha</ThOrdenable>
                  <th className="col-acc px-6 py-3 text-xs font-medium text-gray-500 uppercase">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {tablaMov.filas.map((m, i) => {
                  const producto = productos.find(
                    (p) => p.id === m.producto_id,
                  );
                  const motivoLabel =
                    MOTIVOS_STOCK[m.motivo] || m.motivo;
                  return (
                    <tr key={i} className="hover:bg-gray-50 transition-[background-color]">
                      <td className="col-centro px-6 py-4">
                        <TipoMovimiento tipo={m.tipo} />
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-700">
                        <span className="font-medium">
                          {producto?.nombre || "Producto eliminado"}
                        </span>
                        {m.variante_nombre && (
                          <span className="text-gray-500">
                            {" "}
                            — {m.variante_nombre}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600">
                        {nombreSucursal(m.sucursal || "sucursal_1")}
                      </td>
                      <td className="col-num px-6 py-4 text-sm font-medium text-gray-800 ">
                        {m.cantidad}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600">
                        {motivoLabel}
                        {m.notas && (
                          <StickyNote size={13} className="inline ml-1.5 -mt-0.5 text-amber-500" aria-label="Tiene nota interna">
                            <title>Tiene nota interna</title>
                          </StickyNote>
                        )}
                      </td>
                      <td className="col-centro px-6 py-4 text-sm text-gray-500">
                        {m.fecha ? formatDateTime(m.fecha) : "-"}
                      </td>
                      <td className="col-acc px-6 py-4">
                        <MenuAcciones acciones={[{ label: "Ver detalle", icono: <Eye size={14} />, onClick: () => setDetalleMov(m) }]} />
                      </td>
                    </tr>
                  );
                })}
                {movimientos.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-6 py-12 text-center text-gray-500"
                    >
                      No hay movimientos registrados
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile */}
          <div className="md:hidden space-y-3">
            {movimientos.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                No hay movimientos registrados
              </div>
            ) : (
              tablaMov.filas.map((m, i) => {
                const producto = productos.find((p) => p.id === m.producto_id);
                const motivoLabel =
                  MOTIVOS_STOCK[m.motivo] || m.motivo;
                return (
                  <div
                    key={i}
                    className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <TipoMovimiento tipo={m.tipo} />
                      <span className="text-sm font-bold text-gray-800">
                        x{m.cantidad}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-gray-800">
                      {producto?.nombre || "Producto eliminado"}
                      {m.variante_nombre && (
                        <span className="text-gray-500 font-normal">
                          {" "}
                          — {m.variante_nombre}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                      {nombreSucursal(m.sucursal || "sucursal_1")} · {motivoLabel}
                    </p>
                    <div className="flex items-center justify-between gap-2 mt-1">
                      <p className="text-xs text-gray-500">
                        {m.fecha ? formatDateTime(m.fecha) : "-"}
                        {m.notas && (
                          <span className="inline-flex items-center gap-1 ml-2 text-amber-600">
                            <StickyNote size={12} /> Con nota
                          </span>
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={() => setDetalleMov(m)}
                        className="inline-flex items-center gap-1 text-xs text-blue-600 font-medium"
                      >
                        <Eye size={13} /> Ver detalle
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <Paginacion nombre={["movimiento", "movimientos"]}
            total={tablaMov.total}
            porPagina={tablaMov.porPagina}
            paginaActual={tablaMov.pagina}
            onChange={tablaMov.setPagina}
          />

      {detalleMov && (
        <DetalleMovimientoModal
          movimiento={detalleMov}
          producto={productos.find((p) => p.id === detalleMov.producto_id)}
          onClose={() => setDetalleMov(null)}
        />
      )}

      {showModal && (
        <MovimientoModal
          productoInicial={productoMovimiento}
          sucursalInicial={sucursal}
          onClose={() => {
            setShowModal(false);
            setProductoMovimiento(null);
          }}
          onSave={() => {
            setShowModal(false);
            setProductoMovimiento(null);
            fetchData();
          }}
        />
      )}
    </div>
  );
}
