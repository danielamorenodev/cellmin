import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Download, Search, Settings2, Tag } from "lucide-react";
import toast from "react-hot-toast";
import { productosService } from "../services/productos.service";
import { categoriasService } from "../services/categorias.service";
import { tarjetasService } from "../services/tarjetas.service";
import { cotizacionService } from "../services/cotizacion.service";
import { preciosService } from "../services/precios.service";
import { useAuth } from "../context/AuthContext";
import { formatCurrency, formatUSD, mensajeError, seleccionarAlEscanear } from "../utils/helpers";
import {
  MEDIOS_CONTADO,
  precioMedio,
  precioPlan,
  precioBillete,
  pctPara,
  textoAjuste,
  textoPlan,
  filasLista,
  coincide,
  exportarListaExcel,
} from "../utils/listaPrecios";
import EncabezadoPagina from "../components/ui/EncabezadoPagina";
import Paginacion from "../components/ui/Paginacion";
import { useTabla } from "../hooks/useTabla";

const CAMPO =
  "px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500";

// Etiqueta del ajuste debajo del título de cada columna: verde si es
// descuento, ámbar si es recargo. Sin ajuste no se muestra nada (en crédito,
// "Sin interés"). Siempre ocupa una línea, para que los títulos queden parejos.
function Ajuste({ pct, credito = false }) {
  const texto = textoAjuste(pct);
  let contenido = null;
  if (texto)
    contenido = (
      <span
        className={`px-1.5 py-px rounded text-[11px] font-semibold ${
          pct < 0 ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-700"
        }`}
      >
        {texto}
      </span>
    );
  else if (credito)
    contenido = <span className="px-1.5 py-px rounded text-[11px] font-semibold bg-blue-50 text-blue-700">Sin interés</span>;
  return <span className="mt-1 flex justify-end h-[18px]">{contenido}</span>;
}

// Título de un grupo de columnas (Contado / Crédito), con una línea abajo
function TituloGrupo({ children, color }) {
  return (
    <div className={`mx-3 pb-1.5 border-b-2 ${color} text-center text-[11px] font-semibold uppercase tracking-wider text-gray-600`}>
      {children}
    </div>
  );
}

export default function ListaPrecios() {
  const { user } = useAuth();
  const esAdmin = user?.rol === "administrador";
  const [cargando, setCargando] = useState(true);
  const [productos, setProductos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [tarjetas, setTarjetas] = useState([]);
  const [cfg, setCfg] = useState({ ajustes: { efectivo: 0, transferencia: 0, debito: 0, usd: 0 }, redondeo: 10 });
  const ajustes = cfg.ajustes;
  const [cotizacion, setCotizacion] = useState(null);

  const [busqueda, setBusqueda] = useState("");
  const [categoria, setCategoria] = useState("");
  const [soloStock, setSoloStock] = useState(false);
  const [moneda, setMoneda] = useState("ars");
  const [tarjetaId, setTarjetaId] = useState("");

  useEffect(() => {
    Promise.all([
      productosService.getAll(),
      categoriasService.getAll(),
      tarjetasService.getAll(),
      preciosService.getAjustes(),
      cotizacionService.get().catch(() => null),
    ])
      .then(([p, c, t, a, cot]) => {
        setProductos(p);
        setCategorias(c);
        const credito = t.filter((x) => x.activo !== false && x.credito);
        setTarjetas(credito);
        // Por defecto, la tarjeta con más planes de cuotas (la primera, si empatan)
        const conMasPlanes = credito.reduce((mejor, x) => (!mejor || x.planes.length > mejor.planes.length ? x : mejor), null);
        setTarjetaId(conMasPlanes?.id || "");
        setCfg({ ajustes: { efectivo: a.efectivo, transferencia: a.transferencia, debito: a.debito, usd: a.usd }, redondeo: a.redondeo });
        setCotizacion(cot?.disponible ? cot.venta : null);
      })
      .catch((e) => toast.error(mensajeError(e, "No se pudo cargar la lista de precios")))
      .finally(() => setCargando(false));
  }, []);

  const todas = useMemo(() => filasLista(productos, categorias), [productos, categorias]);
  const hayUsd = todas.some((f) => f.lista_usd != null);
  const enUsd = moneda === "usd" && hayUsd;
  const tarjeta = tarjetas.find((t) => t.id === tarjetaId) || tarjetas[0];
  const planes = tarjeta?.planes || [];

  const filtradas = useMemo(
    () =>
      todas.filter(
        (f) =>
          coincide(f, busqueda) &&
          (!categoria || f.categoria === categoria) &&
          (!soloStock || f.stock > 0) &&
          (!enUsd || f.lista_usd != null),
      ),
    [todas, busqueda, categoria, soloStock, enUsd],
  );
  const tabla = useTabla(filtradas, {
    porPagina: 25,
    ordenInicial: { campo: "producto", dir: "asc" },
    accessors: {
      producto: (f) => `${f.producto} ${f.variante}`,
      lista: (f) => (enUsd ? f.lista_usd : f.lista),
    },
  });

  const base = (f) => (enUsd ? f.lista_usd : f.lista);
  const dinero = enUsd ? formatUSD : formatCurrency;
  const categoriasUsadas = [...new Set(todas.map((f) => f.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));

  const exportar = () => {
    if (!filtradas.length) return toast.error("No hay productos para exportar");
    exportarListaExcel({ filas: filtradas, cfg, tarjetas, cotizacion });
    toast.success(`Lista exportada (${filtradas.length} ${filtradas.length === 1 ? "producto" : "productos"})`);
  };

  const conAjuste = [...MEDIOS_CONTADO, { id: "usd", label: "Dólares" }].filter((m) => textoAjuste(ajustes[m.id]));
  const resumenAjustes =
    (conAjuste.length
      ? conAjuste.map((m) => `${m.label} ${textoAjuste(ajustes[m.id])}`).join(" · ")
      : "Contado a precio de lista") + (cfg.redondeo && conAjuste.length ? ` · Redondeo a ${formatCurrency(cfg.redondeo).replace(",00", "")}` : "");
  const columnas = 2 + MEDIOS_CONTADO.length + 1 + planes.length;

  return (
    <div className="space-y-6">
      <EncabezadoPagina
        titulo="Lista de precios"
        subtitulo="Precio de cada producto según cómo paga el cliente, calculado sobre el precio de lista"
      >
        <button type="button"
          onClick={exportar}
          className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-xl hover:bg-green-700 transition text-sm font-medium"
        >
          <Download size={18} />
          Exportar a Excel
        </button>
      </EncabezadoPagina>

      {/* Filtros y opciones */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-3">
        <div className="barra-filtros flex flex-wrap gap-3 items-end">
          <div className="buscador relative flex-1 min-w-[220px]">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre o código de barras (se puede escanear)..."
              aria-label="Buscar producto"
              onKeyDown={seleccionarAlEscanear}
              onFocus={(e) => e.target.select()}
              className={`${CAMPO} w-full pl-9`}
            />
          </div>
          <select value={categoria} onChange={(e) => setCategoria(e.target.value)} aria-label="Categoría" className={`ancho-completo ${CAMPO}`}>
            <option value="">Todas las categorías</option>
            {categoriasUsadas.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          {tarjetas.length > 0 && (
            <label className="ancho-completo flex items-center gap-2 text-sm text-gray-600 whitespace-nowrap">
              Crédito con
              <select
                value={tarjeta?.id || ""}
                onChange={(e) => setTarjetaId(e.target.value)}
                aria-label="Tarjeta de crédito"
                className={CAMPO}
              >
                {tarjetas.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
          {hayUsd && (
            <div role="group" aria-label="Moneda" className="inline-flex rounded-xl border border-gray-300 overflow-hidden text-sm">
              {[
                ["ars", "Pesos"],
                ["usd", "Dólares"],
              ].map(([valor, texto]) => (
                <button
                  key={valor}
                  type="button"
                  aria-pressed={moneda === valor}
                  onClick={() => setMoneda(valor)}
                  className={`px-3 py-2 ${moneda === valor ? "bg-blue-600 text-white" : "bg-white text-gray-700 hover:bg-gray-50"}`}
                >
                  {texto}
                </button>
              ))}
            </div>
          )}
          <label className="flex items-center gap-2 text-sm text-gray-700 py-2">
            <input type="checkbox" checked={soloStock} onChange={(e) => setSoloStock(e.target.checked)} className="rounded" />
            Solo con stock
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 border-t border-gray-100 pt-3">
          <p>
            <Tag size={13} className="inline -mt-0.5 mr-1" />
            {resumenAjustes}
            {tarjeta && ` · Crédito ${tarjeta.nombre}: ${planes.map((p) => `${textoPlan(p.cuotas)} ${textoAjuste(p.recargo) || "sin interés"}`).join(", ")}`}
            {cotizacion && ` · Dólar ${formatCurrency(cotizacion)}`}
          </p>
          {esAdmin && (
            <Link to="/medios-pago" className="flex items-center gap-1 text-blue-600 hover:underline font-medium">
              <Settings2 size={13} /> Editar descuentos y planes
            </Link>
          )}
        </div>
        {enUsd && (
          <p className="text-xs text-blue-700 bg-blue-50 rounded-lg px-3 py-2">
            En dólares se ven solo los productos con precio en dólares. Los precios en pesos de esos productos están en la vista
            «Pesos» (con el dólar del día).
          </p>
        )}
      </div>

      {/* Tabla (pantallas grandes) */}
      <div className="hidden md:block bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50">
                <th
                  rowSpan={2}
                  className="celda-sub px-4 py-3 text-left align-bottom text-[11px] font-semibold uppercase tracking-wider text-gray-600 sticky left-0 bg-gray-50 z-10 min-w-[220px] border-b border-gray-200"
                >
                  Producto
                </th>
                <th
                  rowSpan={2}
                  className="px-4 py-3 text-right align-bottom text-[11px] font-semibold uppercase tracking-wider text-gray-600 whitespace-nowrap border-b border-gray-200 border-l border-gray-100"
                >
                  Precio de lista
                </th>
                <th colSpan={MEDIOS_CONTADO.length + 1} className="pt-3 font-normal border-l border-gray-100">
                  <TituloGrupo color="border-green-300">Contado</TituloGrupo>
                </th>
                {tarjeta && (
                  <th colSpan={planes.length} className="pt-3 font-normal border-l border-gray-100">
                    <TituloGrupo color="border-blue-300">Crédito · {tarjeta.nombre}</TituloGrupo>
                  </th>
                )}
              </tr>
              <tr className="bg-gray-50 border-b border-gray-200">
                {[...MEDIOS_CONTADO, { id: "usd", label: "Dólares" }].map((m, i) => (
                  <th
                    key={m.id}
                    className={`celda-sub px-3 pt-2 pb-2.5 text-right align-top text-xs font-medium text-gray-700 whitespace-nowrap ${
                      i === 0 ? "border-l border-gray-100" : ""
                    }`}
                  >
                    {m.id === "usd" ? "Dólares (US$)" : m.label}
                    <Ajuste pct={ajustes[m.id]} />
                  </th>
                ))}
                {planes.map((p, i) => (
                  <th
                    key={p.cuotas}
                    className={`celda-sub px-3 pt-2 pb-2.5 text-right align-top text-xs font-medium text-gray-700 whitespace-nowrap ${
                      i === 0 ? "border-l border-gray-100" : ""
                    }`}
                  >
                    {textoPlan(p.cuotas)}
                    <Ajuste pct={p.recargo} credito />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {cargando ? (
                <tr>
                  <td colSpan={columnas} className="text-center py-10 text-gray-400">
                    Cargando...
                  </td>
                </tr>
              ) : tabla.filas.length === 0 ? (
                <tr>
                  <td colSpan={columnas} className="text-center py-10 text-gray-400">
                    No hay productos con esos filtros
                  </td>
                </tr>
              ) : (
                tabla.filas.map((f) => (
                  <tr key={f.id} className="hover:bg-gray-50 group">
                    <td className="px-4 py-2.5 sticky left-0 bg-white group-hover:bg-gray-50 z-10 min-w-[220px] max-w-[320px]">
                      <p className="font-medium text-gray-800 leading-snug">
                        {f.producto}
                        {f.sin_descuento && (
                          <span
                            title="No aplica descuento por medio de pago"
                            className="ml-1.5 align-middle text-[10px] font-semibold text-amber-700 bg-amber-50 rounded px-1"
                          >
                            Sin descuento
                          </span>
                        )}
                        {f.en_usd && (
                          <span className="ml-1.5 align-middle text-[10px] font-semibold text-blue-700 bg-blue-50 rounded px-1">US$</span>
                        )}
                      </p>
                      {(f.variante || f.categoria) && (
                        <p className="text-xs text-gray-500 truncate">{[f.variante, f.categoria].filter(Boolean).join(" · ")}</p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-gray-900 bg-gray-50/60 border-l border-gray-100">
                      {dinero(base(f))}
                    </td>
                    {MEDIOS_CONTADO.map((m, i) => (
                      <td
                        key={m.id}
                        className={`px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-gray-800 ${
                          i === 0 ? "border-l border-gray-100" : ""
                        }`}
                      >
                        {dinero(precioMedio(f, m.id, cfg, enUsd))}
                      </td>
                    ))}
                    <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-gray-800">
                      {precioBillete(f, cfg, cotizacion) != null ? formatUSD(precioBillete(f, cfg, cotizacion)) : "—"}
                    </td>
                    {planes.map((p, i) => {
                      const r = precioPlan(f, p, cfg, enUsd);
                      return (
                        <td
                          key={p.cuotas}
                          className={`px-3 py-2.5 text-right tabular-nums whitespace-nowrap ${i === 0 ? "border-l border-gray-100" : ""}`}
                        >
                          {p.cuotas === 1 ? (
                            <span className="text-gray-800">{dinero(r.total)}</span>
                          ) : (
                            <>
                              <span className="text-gray-800">
                                <span className="text-xs text-gray-500">{p.cuotas} ×</span> {dinero(r.cuota)}
                              </span>
                              <span className="block text-[11px] text-gray-500">Total {dinero(r.total)}</span>
                            </>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Paginacion
          total={tabla.total}
          porPagina={tabla.porPagina}
          paginaActual={tabla.pagina}
          onChange={tabla.setPagina}
          nombre={["producto", "productos"]}
        />
      </div>

      {/* Tarjetas (celular) */}
      <div className="md:hidden space-y-3">
        {cargando ? (
          <p className="text-center py-10 text-gray-400">Cargando...</p>
        ) : tabla.filas.length === 0 ? (
          <p className="text-center py-10 text-gray-400">No hay productos con esos filtros</p>
        ) : (
          tabla.filas.map((f) => (
            <div key={f.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-gray-800 leading-snug">{f.producto}</p>
                  {(f.variante || f.categoria) && (
                    <p className="text-xs text-gray-500">{[f.variante, f.categoria].filter(Boolean).join(" · ")}</p>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[11px] uppercase text-gray-500">Precio de lista</p>
                  <p className="font-semibold text-gray-900 tabular-nums">{dinero(base(f))}</p>
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-center">
                {MEDIOS_CONTADO.map((m) => (
                  <div key={m.id} className="bg-gray-50 rounded-lg py-1.5">
                    <dt className="text-[11px] text-gray-500 leading-tight">
                      {m.label}
                      <span className="block h-4">{textoAjuste(pctPara(f, m.id, ajustes))}</span>
                    </dt>
                    <dd className="text-sm font-medium text-gray-800 tabular-nums">{dinero(precioMedio(f, m.id, cfg, enUsd))}</dd>
                  </div>
                ))}
                <div className="bg-gray-50 rounded-lg py-1.5">
                  <dt className="text-[11px] text-gray-500 leading-tight">
                    Dólares
                    <span className="block h-4">{textoAjuste(pctPara(f, "usd", ajustes))}</span>
                  </dt>
                  <dd className="text-sm font-medium text-gray-800 tabular-nums">
                    {precioBillete(f, cfg, cotizacion) != null ? formatUSD(precioBillete(f, cfg, cotizacion)) : "—"}
                  </dd>
                </div>
              </dl>
              {tarjeta && (
                <div className="mt-3">
                  <p className="text-[11px] uppercase text-gray-500 mb-1">Crédito · {tarjeta.nombre}</p>
                  <ul className="divide-y divide-gray-100 text-sm">
                    {planes.map((p) => {
                      const r = precioPlan(f, p, cfg, enUsd);
                      return (
                        <li key={p.cuotas} className="flex justify-between py-1 tabular-nums">
                          <span className="text-gray-600">
                            {textoPlan(p.cuotas)} {textoAjuste(p.recargo) || "sin interés"}
                          </span>
                          <span className="text-gray-800">
                            {p.cuotas > 1 ? `${p.cuotas} × ${dinero(r.cuota)}` : dinero(r.total)}
                            {p.cuotas > 1 && <span className="text-xs text-gray-500"> ({dinero(r.total)})</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          ))
        )}
        <Paginacion
          total={tabla.total}
          porPagina={tabla.porPagina}
          paginaActual={tabla.pagina}
          onChange={tabla.setPagina}
          compacto
          nombre={["producto", "productos"]}
        />
      </div>
    </div>
  );
}
