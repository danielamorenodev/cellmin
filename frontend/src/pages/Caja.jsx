import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import InputNumero from "../components/ui/InputNumero";
import {
  StickyNote,
  Check,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eye,
  DollarSign,
  Lock,
  Minus,
  Plus,
  Search,
  Unlock,
  X,
} from "lucide-react";
import { cajaService } from "../services/caja.service";
import toast from "react-hot-toast";
import { confirmar } from "../utils/confirmar";
import Paginacion from "../components/ui/Paginacion";
import ThOrdenable from "../components/ui/ThOrdenable";
import { useTabla } from "../hooks/useTabla";
import { useAuth } from "../context/AuthContext";
import { useSucursales } from "../hooks/useSucursales";
import MenuAcciones from "../components/ui/MenuAcciones";
import { useCotizacion } from "../hooks/useCotizacion";
import {
  formatCurrency,
  formatDateTime,
  formatUSD,
  mensajeError,
  nombreMedio,
  nombreSucursal,
  parsearMetodoPago,
  parsearMoneda,
} from "../utils/helpers";

// Separa los movimientos de la caja por origen, para no mezclar las
// cancelaciones de ventas con los movimientos hechos a mano
const CONCEPTOS_MOV = {
  manual: "Movimientos manuales",
  cobro_reparacion: "Cobros de reparaciones",
  cancelacion_venta: "Ventas canceladas (devoluciones)",
  vuelto: "Vueltos entregados (en pesos)",
  devolucion_reparacion: "Devoluciones de reparaciones",
  devolucion_venta: "Devoluciones de ventas",
};
const grupoMovimiento = (m) => {
  if (m.concepto === "cancelacion_venta") return "cancelacion_venta";
  if (m.concepto === "devolucion_reparacion") return "devolucion_reparacion";
  if (m.concepto === "devolucion_venta") return "devolucion_venta";
  if (m.concepto === "vuelto") return "vuelto";
  if (m.concepto === "reparacion") return "cobro_reparacion";
  return "manual";
};
const etiquetaConcepto = (m) =>
  m.concepto === "venta"
    ? "Venta"
    : m.concepto === "reparacion"
      ? "Reparación"
      : m.concepto === "cancelacion_venta"
        ? "Cancelación"
        : m.concepto === "devolucion_reparacion" || m.concepto === "devolucion_venta"
          ? "Devolución"
          : m.concepto === "vuelto"
            ? "Vuelto"
            : m.tipo === "ingreso"
              ? "Ingreso"
              : "Egreso";
const etiquetaMetodo = (m) => (m ? nombreMedio(m) : "-");

const totalesMovimientos = (movs = []) => {
  const t = {};
  movs.forEach((m) => {
    const g = grupoMovimiento(m);
    t[g] = (t[g] || 0) + (m.tipo === "ingreso" ? m.monto : -m.monto);
  });
  return t;
};

function AbrirCajaModal({ onClose, onSave }) {
  const { opciones, unica, porDefecto } = useSucursales();
  const [monto, setMonto] = useState("");
  const [sucursal, setSucursal] = useState(porDefecto);
  const [notas, setNotas] = useState("");
  const [loading, setLoading] = useState(false);

  const [montoDisplay, setMontoDisplay] = useState("");
  const [esperado, setEsperado] = useState(null); // efectivo que dejó el cierre anterior

  // Al elegir la sucursal se busca lo que quedó en la caja la última vez
  useEffect(() => {
    let vigente = true;
    cajaService
      .getEsperado(sucursal)
      .then((d) => {
        if (!vigente) return;
        setEsperado(d?.esperado ?? null);
        // Se propone el monto esperado; se puede corregir si el conteo real es otro
        if (d?.esperado != null) {
          setMontoDisplay(
            new Intl.NumberFormat("es-AR", {
              maximumFractionDigits: 2,
            }).format(d.esperado),
          );
        } else {
          setMontoDisplay("");
        }
      })
      .catch(() => vigente && setEsperado(null));
    return () => {
      vigente = false;
    };
  }, [sucursal]);

  const montoContado = parsearMoneda(montoDisplay) || 0;
  const difApertura = esperado != null ? montoContado - esperado : 0;

  const handleMontoChange = (valor) => {
    // Permitir solo números y coma
    const limpio = valor.replace(/[^\d,]/g, "");

    // Separar parte entera y decimal por coma
    const partes = limpio.split(",");
    const entera = partes[0];
    const decimal = partes.length > 1 ? partes[1].slice(0, 2) : null;

    // Formatear parte entera con puntos de miles
    const enteraFormateada = entera
      ? new Intl.NumberFormat("es-AR").format(parseInt(entera) || 0)
      : "";

    setMontoDisplay(
      decimal !== null ? `${enteraFormateada},${decimal}` : enteraFormateada,
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await cajaService.abrir({
        monto_inicial: parsearMoneda(montoDisplay),
        sucursal,
        notas,
      });
      toast.success("Caja abierta correctamente");
      onSave();
    } catch (error) {
      toast.error(mensajeError(error, "Error al abrir la caja"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl">
        <div className="p-6 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-800">Abrir Caja</h2>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Sucursal *
            </label>
            {unica ? (
              <div className="w-full px-3 py-2 border border-gray-200 bg-gray-50 rounded-xl text-sm text-gray-700">
                {nombreSucursal(unica)}
              </div>
            ) : (
              <select
                value={sucursal}
                onChange={(e) => setSucursal(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {opciones.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Monto inicial *
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm font-medium">
                $
              </span>
              <input
                type="text"
                inputMode="decimal"
                required
                value={montoDisplay}
                onChange={(e) => handleMontoChange(e.target.value)}
                placeholder="0,00"
                className="w-full pl-7 pr-4 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            {esperado != null && (
              <p className="text-xs text-gray-500 mt-1">
                Según el cierre anterior quedaron{" "}
                <span className="font-medium">{formatCurrency(esperado)}</span>{" "}
                en caja.
              </p>
            )}
          </div>
          {esperado != null && Math.abs(difApertura) > 0.01 && (
            <div
              className={`rounded-xl px-4 py-3 text-sm ${
                difApertura > 0
                  ? "bg-blue-50 text-blue-700"
                  : "bg-red-50 text-red-700"
              }`}
            >
              <p className="font-medium">
                {difApertura > 0 ? "Sobran" : "Faltan"}{" "}
                {formatCurrency(Math.abs(difApertura))} respecto de lo esperado
              </p>
              <p className="text-xs opacity-80">
                La diferencia queda registrada en los detalles de esta caja.
                Si querés, aclará el motivo en las notas.
              </p>
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Notas
            </label>
            <textarea
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              rows={2}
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
              className="flex-1 py-2 bg-green-600 text-white rounded-xl text-sm hover:bg-green-700 disabled:bg-green-400 transition"
            >
              {loading ? "Abriendo..." : "Abrir Caja"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function CerrarCajaModal({ caja, onClose, onSave }) {
  const METODOS = [
    { key: "efectivo", label: "Efectivo" },
    { key: "transferencia", label: "Transferencia" },
    { key: "debito", label: "Débito" },
    { key: "credito", label: "Crédito" },
    { key: "usd", label: "Dólares (US$)" },
  ];
  const cotizacion = useCotizacion();

  const [montos, setMontos] = useState(
    METODOS.map((m) => ({ metodo: m.key, monto: "", display: "" })),
  );
  const [notas, setNotas] = useState("");
  const [loading, setLoading] = useState(false);
  const [dejar, setDejar] = useState({ monto: 0, display: "" });

  const totalMovimientos = (caja.movimientos || []).reduce(
    (acc, m) => (m.tipo === "ingreso" ? acc + m.monto : acc - m.monto),
    0,
  );
  const excedenteVentas = caja.excedente_ventas || 0;
  const montoEsperadoTotal =
    caja.esperado_total ??
    caja.monto_inicial + (caja.total_ventas_hoy || 0) + totalMovimientos;

  // Calcular esperado por método basado en ventas y movimientos
  // El esperado por método lo calcula el servidor (en pesos). Los dólares se
  // cuentan en billetes (US$) y se valúan al promedio con que se cobraron.
  const esperadoPorMetodo = () => ({
    efectivo: caja.monto_inicial,
    transferencia: 0,
    debito: 0,
    credito: 0,
    usd: 0,
    ...(caja.esperado_por_metodo || {}),
  });
  const esperado = esperadoPorMetodo();
  const esperadoUSD = caja.esperado_usd || 0;
  const tasaUSD =
    esperadoUSD > 0 ? (esperado.usd || 0) / esperadoUSD : cotizacion.venta || 0;
  // lo contado en dólares, expresado en pesos
  const valorEnPesos = (clave, monto) =>
    clave === "usd" ? monto * tasaUSD : monto;

  const handleMontoChange = (index, valor) => {
    const limpio = valor.replace(/[^\d,]/g, "");
    const partes = limpio.split(",");
    const entera = partes[0];
    const decimal = partes.length > 1 ? partes[1].slice(0, 2) : null;
    const enteraFormateada = entera
      ? new Intl.NumberFormat("es-AR").format(parseInt(entera) || 0)
      : "";
    const display =
      decimal !== null ? `${enteraFormateada},${decimal}` : enteraFormateada;
    const monto = parsearMoneda(display);

    const newMontos = [...montos];
    newMontos[index] = { ...newMontos[index], monto, display };
    setMontos(newMontos);
  };

  const totalReal = montos.reduce(
    (acc, m) => acc + valorEnPesos(m.metodo, m.monto || 0),
    0,
  );
  const efectivoContado = montos.find((m) => m.metodo === "efectivo")?.monto || 0;
  const excedeDejar = dejar.monto > efectivoContado + 0.001;

  const handleDejarChange = (valor) => {
    const limpio = valor.replace(/[^\d,]/g, "");
    const partes = limpio.split(",");
    const entera = partes[0];
    const decimal = partes.length > 1 ? partes[1].slice(0, 2) : null;
    const enteraFormateada = entera
      ? new Intl.NumberFormat("es-AR").format(parseInt(entera) || 0)
      : "";
    const display =
      decimal !== null ? `${enteraFormateada},${decimal}` : enteraFormateada;
    setDejar({ monto: parsearMoneda(display) || 0, display });
  };

  const dejarTodo = () =>
    setDejar({
      monto: efectivoContado,
      display: new Intl.NumberFormat("es-AR", {
        maximumFractionDigits: 2,
      }).format(efectivoContado),
    });

  const diferenciaPorMetodo = METODOS.map((m) => {
    const montoIngresado = valorEnPesos(
      m.key,
      montos.find((mo) => mo.metodo === m.key)?.monto || 0,
    );
    const montoEsperado = esperado[m.key] || 0;
    return {
      metodo: m.key,
      label: m.label,
      esperado: montoEsperado,
      real: montoIngresado,
      diferencia: montoIngresado - montoEsperado,
    };
  }).filter((d) => d.esperado > 0 || d.real > 0);

  const hayDiferencias = diferenciaPorMetodo.some(
    (d) => Math.abs(d.diferencia) > 0.01,
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (excedeDejar) {
      toast.error("No podés dejar en caja más efectivo del que contaste");
      return;
    }
    if (
      !(await confirmar({
        titulo: "Cerrar caja",
        mensaje: "¿Estás seguro de que querés cerrar la caja?",
        detalle: hayDiferencias
          ? "Hay diferencias entre lo esperado y lo contado: quedan registradas en el cierre. Después de cerrar no se pueden registrar más ventas en esta caja."
          : "Después de cerrar no se pueden registrar más ventas en esta caja.",
        textoConfirmar: "Sí, cerrar la caja",
        peligro: hayDiferencias,
      }))
    )
      return;
    setLoading(true);
    try {
      const result = await cajaService.cerrar({
        montos_por_metodo: montos.map((m) => ({
          metodo: m.metodo,
          monto: m.monto || 0,
        })),
        dejar_en_caja: dejar.monto || 0,
        notas,
        caja_id: caja.es_mia ? undefined : caja.id,
      });
      toast.success("Caja cerrada correctamente");
      onSave(result);
    } catch (error) {
      toast.error(mensajeError(error, "Error al cerrar la caja"));
    } finally {
      setLoading(false);
    }
  };

  const difTotal = totalReal - montoEsperadoTotal;
  const colorDif = (d) =>
    Math.abs(d) < 0.01 ? "text-green-700" : d > 0 ? "text-blue-600" : "text-red-600";
  const SUBTITULO = "text-xs font-semibold uppercase tracking-wide text-gray-500";

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-lg lg:max-w-5xl shadow-xl max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-gray-100 shrink-0">
          <h2 className="text-lg font-semibold text-gray-800">Cerrar caja</h2>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          {/* En pantallas anchas, dos columnas: a la izquierda el conteo y a
              la derecha el resumen, así se ve todo sin desplazarse */}
          <div className="overflow-y-auto min-h-0 flex-1 lg:grid lg:grid-cols-[1.25fr_1fr] lg:divide-x lg:divide-gray-100">
            <div className="px-6 py-5 space-y-5 lg:overflow-y-auto">
              {/* Conteo por método: esperado, contado y diferencia en una tabla */}
              <section className="space-y-2">
                <h3 className={SUBTITULO}>Monto contado por método</h3>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-gray-500">
                      <th className="text-left font-medium pb-1">Método</th>
                      <th className="text-right font-medium pb-1 px-2">Esperado</th>
                      <th className="text-left font-medium pb-1 px-2">Contado</th>
                      <th className="text-right font-medium pb-1 w-24">Diferencia</th>
                    </tr>
                  </thead>
                  <tbody>
                    {METODOS.map((m, index) => {
                      const esUSD = m.key === "usd";
                      // esperado en la unidad en que se cuenta (US$ para dólares)
                      const esp = esUSD ? esperadoUSD : esperado[m.key] || 0;
                      const contado = montos[index].monto || 0;
                      const fmt = esUSD ? formatUSD : formatCurrency;
                      const dif = Math.round((contado - esp) * 100) / 100;
                      return (
                        <tr key={m.key}>
                          <td className="py-1 pr-2 text-gray-700 whitespace-nowrap">{m.label}</td>
                          <td className="py-1 px-2 text-right text-gray-500 whitespace-nowrap">{fmt(esp)}</td>
                          <td className="py-1 px-2">
                            <div className="relative">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-xs font-medium pointer-events-none">
                                {esUSD ? "US$" : "$"}
                              </span>
                              <input
                                type="text"
                                inputMode={esUSD ? "decimal" : "numeric"}
                                value={montos[index].display}
                                onChange={(e) => handleMontoChange(index, e.target.value)}
                                placeholder="0"
                                aria-label={`Contado en ${m.label}`}
                                className={`w-full ${esUSD ? "pl-11" : "pl-7"} pr-3 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500`}
                              />
                            </div>
                          </td>
                          <td className={`py-1 text-right text-xs font-medium whitespace-nowrap ${colorDif(dif)}`}>
                            {montos[index].display === "" && esp === 0 ? (
                              <span className="text-gray-300">—</span>
                            ) : Math.abs(dif) < 0.01 ? (
                              <span className="inline-flex items-center gap-1">
                                <Check size={14} /> OK
                              </span>
                            ) : (
                              <>
                                {dif > 0 ? "Sobran " : "Faltan "}
                                {fmt(Math.abs(dif))}
                                {esUSD && (
                                  <span className="block text-[11px] font-normal opacity-80">
                                    ≈ {formatCurrency(Math.abs(dif) * tasaUSD)}
                                  </span>
                                )}
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {tasaUSD > 0 && (esperadoUSD > 0 || montos.find((m) => m.metodo === "usd")?.monto > 0) && (
                  <p className="text-xs text-gray-500">
                    Los dólares se valúan a {formatCurrency(tasaUSD)} cada uno
                    {esperadoUSD > 0
                      ? " (promedio con el que se cobraron)."
                      : " (dólar actual)."}
                  </p>
                )}
              </section>

              {/* Efectivo que queda en la caja para mañana */}
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className={SUBTITULO}>Dejar en caja (efectivo)</h3>
                  <button
                    type="button"
                    onClick={dejarTodo}
                    disabled={efectivoContado <= 0}
                    className="text-xs text-blue-600 hover:underline disabled:text-gray-300 disabled:no-underline"
                  >
                    Dejar todo el efectivo contado
                  </button>
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-xs font-medium pointer-events-none">
                    $
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={dejar.display}
                    onChange={(e) => handleDejarChange(e.target.value)}
                    placeholder="0"
                    aria-label="Efectivo que queda en la caja"
                    className={`w-full pl-7 pr-3 py-1.5 border rounded-lg text-sm focus:outline-none focus:ring-2 ${
                      excedeDejar
                        ? "border-red-400 focus:ring-red-400"
                        : "border-gray-300 focus:ring-blue-500"
                    }`}
                  />
                </div>
                {excedeDejar ? (
                  <p className="text-xs text-red-600">
                    Es más que el efectivo contado ({formatCurrency(efectivoContado)}).
                  </p>
                ) : (
                  <p className="text-xs text-gray-500">
                    Se retira {formatCurrency(Math.max(0, efectivoContado - (dejar.monto || 0)))}.
                    Lo que dejes será el monto inicial esperado de la próxima apertura.
                  </p>
                )}
              </section>
            </div>

            <div className="px-6 pb-5 pt-0 lg:pt-5 space-y-5 lg:overflow-y-auto">
              {/* Resumen del día */}
              <section className="space-y-2">
                <h3 className={SUBTITULO}>Resumen del día</h3>
                <div className="bg-gray-50 rounded-lg p-3 space-y-1.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-600">Monto inicial</span>
                    <span className="font-medium">{formatCurrency(caja.monto_inicial)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Total ventas</span>
                    <span className="font-medium text-green-700">
                      + {formatCurrency(caja.total_ventas_hoy || 0)}
                    </span>
                  </div>
                  {excedenteVentas > 0.001 && (
                    <div className="flex justify-between">
                      <span className="text-gray-600">Dólares cobrados de más (vuelto)</span>
                      <span className="font-medium text-green-700">
                        + {formatCurrency(excedenteVentas)}
                      </span>
                    </div>
                  )}
                  {Object.entries(totalesMovimientos(caja.movimientos))
                    .filter(([, v]) => Math.abs(v) > 0.001)
                    .map(([g, v]) => (
                      <div key={g} className="flex justify-between">
                        <span className="text-gray-600">{CONCEPTOS_MOV[g]}</span>
                        <span className={`font-medium ${v >= 0 ? "text-green-700" : "text-red-600"}`}>
                          {v >= 0 ? "+" : ""}
                          {formatCurrency(v)}
                        </span>
                      </div>
                    ))}
                  {caja.monto_esperado_apertura != null &&
                    Math.abs(caja.diferencia_apertura || 0) > 0.01 && (
                      <p
                        className={`text-xs pt-1 ${
                          caja.diferencia_apertura > 0 ? "text-blue-600" : "text-red-600"
                        }`}
                      >
                        Al abrir esta caja se esperaban{" "}
                        {formatCurrency(caja.monto_esperado_apertura)} y se contaron{" "}
                        {formatCurrency(caja.monto_inicial)} (
                        {caja.diferencia_apertura > 0 ? "sobraban " : "faltaban "}
                        {formatCurrency(Math.abs(caja.diferencia_apertura))}).
                      </p>
                    )}
                </div>
              </section>

              {/* Totales del cierre */}
              <section className="space-y-2">
                <h3 className={SUBTITULO}>Totales del cierre</h3>
                <div className="rounded-lg border border-gray-200 p-3 space-y-1.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-600">Total esperado</span>
                    <span className="font-semibold">{formatCurrency(montoEsperadoTotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Total contado</span>
                    <span className="font-semibold">{formatCurrency(totalReal)}</span>
                  </div>
                  <div
                    className={`flex justify-between font-bold border-t border-gray-200 pt-1.5 ${colorDif(difTotal)}`}
                  >
                    <span>Diferencia total</span>
                    <span>
                      {difTotal >= 0 ? "+" : ""}
                      {formatCurrency(difTotal)}
                    </span>
                  </div>
                  {hayDiferencias && (
                    <p className="text-xs text-gray-500">
                      El detalle de lo que sobra o falta está en la columna Diferencia.
                    </p>
                  )}
                </div>
              </section>

              <section className="space-y-2">
                <label htmlFor="cierre-notas" className={SUBTITULO + " block"}>
                  Notas
                </label>
                <textarea
                  id="cierre-notas"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  rows={2}
                  placeholder="Opcional: por ejemplo, el motivo de una diferencia"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                />
              </section>
            </div>
          </div>

          {/* Pie fijo: siempre visible */}
          <div className="flex gap-3 lg:justify-end px-6 py-3 border-t border-gray-100 bg-white rounded-b-2xl shrink-0">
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
              className="flex-1 lg:flex-none lg:w-44 py-2 bg-red-600 text-white rounded-lg text-sm hover:bg-red-700 disabled:bg-red-400 transition"
            >
              {loading ? "Cerrando..." : "Cerrar caja"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function MovimientoModal({ onClose, onSave }) {
  const [form, setForm] = useState({
    tipo: "ingreso",
    monto: "",
    motivo: "",
    metodo_pago: "efectivo",
    notas: "",
  });
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!(parseFloat(form.monto) > 0)) {
      toast.error("Ingresá un monto mayor a 0");
      return;
    }
    if (
      !(await confirmar({
        mensaje: `¿Estás seguro de que querés registrar ${form.tipo === "egreso" ? "un egreso" : "un ingreso"} de ${formatCurrency(parseFloat(form.monto))} en la caja?`,
        detalle: form.motivo ? `Motivo: ${form.motivo}` : undefined,
        textoConfirmar: "Sí, registrar",
      }))
    )
      return;
    setLoading(true);
    try {
      await cajaService.agregarMovimiento({
        tipo: form.tipo,
        monto: parseFloat(form.monto),
        motivo: form.motivo,
        metodo_pago: form.metodo_pago,
        notas: form.notas || null,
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

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl">
        <div className="p-6 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-800">
            Nuevo Movimiento
          </h2>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setForm({ ...form, tipo: "ingreso" })}
              className={`py-2 rounded-xl text-sm font-medium transition ${
                form.tipo === "ingreso"
                  ? "bg-green-600 text-white"
                  : "border border-gray-300 text-gray-600 hover:bg-gray-50"
              }`}
            >
              + Ingreso
            </button>
            <button
              type="button"
              onClick={() => setForm({ ...form, tipo: "egreso" })}
              className={`py-2 rounded-xl text-sm font-medium transition ${
                form.tipo === "egreso"
                  ? "bg-red-600 text-white"
                  : "border border-gray-300 text-gray-600 hover:bg-gray-50"
              }`}
            >
              - Egreso
            </button>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Monto *
            </label>
            <InputNumero
              value={form.monto}
              onChange={(v) => setForm({ ...form, monto: v })}
              required
              placeholder="$ 0.00"
              className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Método de pago *
            </label>
            <select
              value={form.metodo_pago}
              onChange={(e) =>
                setForm({ ...form, metodo_pago: e.target.value })
              }
              className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="efectivo">Efectivo</option>
              <option value="transferencia">Transferencia</option>
              <option value="debito">Débito</option>
              <option value="credito">Crédito</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Motivo *
            </label>
            <input
              type="text"
              required
              value={form.motivo}
              onChange={(e) => setForm({ ...form, motivo: e.target.value })}
              placeholder="ej: Pago de servicios, retiro de efectivo..."
              className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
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
              {loading ? "Guardando..." : "Registrar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
function ResumenCierre({ resultado, onClose }) {
  const diferencia = resultado.diferencia || 0;
  const metodosLabel = {
    efectivo: "Efectivo",
    transferencia: "Transferencia",
    debito: "Débito",
    credito: "Crédito",
    usd: "Dólares (US$)",
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-800">
            Resumen de Cierre
          </h2>
        </div>
        <div className="p-6 space-y-4">
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Total ventas del día</span>
              <span className="font-semibold text-green-700">
                {formatCurrency(resultado.total_ventas)}
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Monto esperado total</span>
              <span className="font-semibold">
                {formatCurrency(resultado.monto_esperado)}
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Monto real contado</span>
              <span className="font-semibold">
                {formatCurrency(resultado.monto_real)}
              </span>
            </div>
            <div
              className={`flex justify-between font-bold p-3 rounded-xl text-sm ${
                diferencia === 0
                  ? "bg-green-50 text-green-700"
                  : diferencia > 0
                    ? "bg-blue-50 text-blue-700"
                    : "bg-red-50 text-red-700"
              }`}
            >
              <span>Diferencia total</span>
              <span>
                {diferencia >= 0 ? "+" : ""}
                {formatCurrency(diferencia)}
              </span>
            </div>
          </div>

          {/* Efectivo que queda y efectivo que se retira */}
          {resultado.monto_dejado !== undefined && (
            <div className="bg-gray-50 rounded-xl p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-600">Efectivo dejado en caja</span>
                <span className="font-semibold">
                  {formatCurrency(resultado.monto_dejado || 0)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Efectivo retirado</span>
                <span className="font-semibold">
                  {formatCurrency(resultado.monto_retirado || 0)}
                </span>
              </div>
              <p className="text-xs text-gray-500">
                Lo dejado será el monto inicial esperado de la próxima apertura.
              </p>
            </div>
          )}

          {/* Diferencia que hubo al abrir esta caja */}
          {resultado.monto_esperado_apertura != null &&
            Math.abs(resultado.diferencia_apertura || 0) > 0.01 && (
              <div
                className={`rounded-xl px-4 py-3 text-sm ${
                  resultado.diferencia_apertura > 0
                    ? "bg-blue-50 text-blue-700"
                    : "bg-red-50 text-red-700"
                }`}
              >
                <p className="font-medium">Diferencia al abrir esta caja</p>
                <p className="text-xs opacity-80">
                  Se esperaban {formatCurrency(resultado.monto_esperado_apertura)}{" "}
                  y se abrió con {formatCurrency(resultado.monto_inicial)}:{" "}
                  {resultado.diferencia_apertura > 0 ? "sobraron" : "faltaron"}{" "}
                  {formatCurrency(Math.abs(resultado.diferencia_apertura))}.
                </p>
              </div>
            )}

          {/* Detalle por método */}
          {resultado.esperado_por_metodo && (
            <div>
              <p className="text-sm font-medium text-gray-700 mb-2">
                Detalle por método de pago
              </p>
              <div className="space-y-2">
                {Object.entries(resultado.esperado_por_metodo).map(
                  ([metodo, esperado]) => {
                    const real =
                      resultado.montos_reales_por_metodo?.[metodo] || 0;
                    const diff =
                      resultado.diferencias_por_metodo?.[metodo] || 0;
                    return (
                      <div
                        key={metodo}
                        className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-3"
                      >
                        <span className="text-sm font-medium text-gray-700">
                          {metodosLabel[metodo] || metodo}
                        </span>
                        <div className="text-right space-y-0.5">
                          {metodo === "usd" && resultado.usd_esperado != null && (
                            <>
                              <p className="text-xs text-gray-500">
                                Esperado: {formatUSD(resultado.usd_esperado)}
                              </p>
                              <p className="text-xs text-gray-500">
                                Contado: {formatUSD(resultado.usd_contado || 0)}
                              </p>
                            </>
                          )}
                          <p className="text-xs text-gray-500">
                            Esperado: {formatCurrency(esperado)}
                          </p>
                          <p className="text-xs text-gray-500">
                            Real: {formatCurrency(real)}
                          </p>
                          <p
                            className={`text-xs font-bold ${
                              diff === 0
                                ? "text-green-700"
                                : diff > 0
                                  ? "text-blue-600"
                                  : "text-red-600"
                            }`}
                          >
                            {diff >= 0 ? "+" : ""}
                            {formatCurrency(diff)}
                          </p>
                        </div>
                      </div>
                    );
                  },
                )}
              </div>
            </div>
          )}

          <button type="button" data-cerrar
            onClick={onClose}
            className="w-full py-2 bg-gray-800 text-white rounded-xl text-sm hover:bg-gray-900 transition"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}

function ListadoCajas({ abiertas, esAdmin, miCajaAbierta, onAbrir, onVer }) {
  const tabla = useTabla(abiertas, {
    porPagina: 10,
    ordenInicial: { campo: "fecha_apertura", dir: "asc" },
    accessors: {
      fecha_apertura: (c) =>
        c.fecha_apertura ? new Date(c.fecha_apertura).getTime() : null,
    },
  });

  if (abiertas.length === 0) {
    return (
      <div className="text-center py-16 bg-white rounded-2xl border border-gray-100">
        <Lock size={48} className="mx-auto text-gray-300 mb-3" />
        <p className="text-gray-500 font-medium">No hay cajas abiertas</p>
        <p className="text-gray-500 text-sm mt-1">
          Abrí la caja para comenzar a registrar ventas
        </p>
        {!miCajaAbierta && (
          <button type="button"
            onClick={onAbrir}
            className="mt-4 px-6 py-2 bg-green-600 text-white rounded-xl text-sm hover:bg-green-700 transition"
          >
            Abrir Caja Ahora
          </button>
        )}
      </div>
    );
  }

  const acciones = (c) => [
    {
      label: "Ver detalle",
      icono: <Eye size={15} />,
      onClick: () => onVer(c),
    },
    c.es_mia && {
      label: "Registrar movimiento",
      icono: <Plus size={15} />,
      onClick: () => onVer(c, "movimiento"),
    },
    (c.es_mia || esAdmin) && {
      label: "Cerrar caja",
      icono: <Lock size={15} />,
      peligro: true,
      onClick: () => onVer(c, "cerrar"),
    },
  ];

  const saldo = (c) => c.esperado_total ?? c.monto_inicial;

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
      {/* Desktop */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50 border-b border-gray-100">
            <tr>
              <ThOrdenable campo="sucursal" tabla={tabla} className="px-6 py-3">Sucursal</ThOrdenable>
              <ThOrdenable campo="usuario_apertura_nombre" tabla={tabla} className="px-6 py-3">Abierta por</ThOrdenable>
              <ThOrdenable campo="fecha_apertura" tabla={tabla} className="px-6 py-3">Apertura</ThOrdenable>
              <ThOrdenable campo="monto_inicial" tabla={tabla} className="px-6 py-3">Monto inicial</ThOrdenable>
              <ThOrdenable campo="total_ventas_hoy" tabla={tabla} className="px-6 py-3">Ventas del día</ThOrdenable>
              <ThOrdenable campo="esperado_total" tabla={tabla} className="px-6 py-3">Saldo estimado</ThOrdenable>
              <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {tabla.filas.map((c) => (
              <tr key={c.id} className="hover:bg-gray-50 transition-[background-color]">
                <td className="px-6 py-4">
                  <button type="button"
                    onClick={() => onVer(c)}
                    className="font-medium text-blue-600 hover:text-blue-800 hover:underline whitespace-nowrap"
                  >
                    {nombreSucursal(c.sucursal)}
                  </button>
                  {c.es_mia && (
                    <span className="ml-2 px-2 py-0.5 bg-green-100 text-green-700 rounded-lg text-xs font-medium">
                      Tu caja
                    </span>
                  )}
                </td>
                <td className="px-6 py-4 text-sm text-gray-700">
                  {c.usuario_apertura_nombre || "—"}
                </td>
                <td className="col-centro px-6 py-4 text-sm text-gray-600">
                  {c.fecha_apertura ? formatDateTime(c.fecha_apertura) : "-"}
                </td>
                <td className="col-num px-6 py-4 text-sm text-gray-700">
                  {formatCurrency(c.monto_inicial)}
                </td>
                <td className="col-num px-6 py-4 text-sm font-medium text-green-700">
                  {formatCurrency(c.total_ventas_hoy || 0)}
                </td>
                <td className="col-num px-6 py-4 text-sm font-semibold text-gray-800">
                  {formatCurrency(saldo(c))}
                </td>
                <td className="col-acc px-6 py-4 ">
                  <div className="flex items-center gap-2">
                    <button type="button"
                      onClick={() => onVer(c)}
                      title="Ver detalle"
                      className="p-1 text-gray-500 hover:text-gray-600"
                    >
                      <ChevronRight size={16} />
                    </button>
                    <MenuAcciones acciones={acciones(c)} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile */}
      <div className="md:hidden divide-y divide-gray-100">
        {tabla.filas.map((c) => (
          <div key={c.id} className="p-4 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <button type="button"
                  onClick={() => onVer(c)}
                  className="font-medium text-blue-600"
                >
                  {nombreSucursal(c.sucursal)}
                </button>
                {c.es_mia && (
                  <span className="ml-2 px-2 py-0.5 bg-green-100 text-green-700 rounded-lg text-xs font-medium">
                    Tu caja
                  </span>
                )}
                <p className="text-xs text-gray-500 mt-0.5">
                  {c.usuario_apertura_nombre || "—"} ·{" "}
                  {c.fecha_apertura ? formatDateTime(c.fecha_apertura) : "-"}
                </p>
              </div>
              <MenuAcciones acciones={acciones(c)} />
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-500">
                Ventas: <b className="text-green-700">{formatCurrency(c.total_ventas_hoy || 0)}</b>
              </span>
              <span className="text-gray-500">
                Saldo: <b className="text-gray-800">{formatCurrency(saldo(c))}</b>
              </span>
            </div>
          </div>
        ))}
      </div>
      <Paginacion nombre={["caja abierta", "cajas abiertas"]}
        total={tabla.total}
        porPagina={tabla.porPagina}
        paginaActual={tabla.pagina}
        onChange={tabla.setPagina}
        compacto
      />
    </div>
  );
}

export default function Caja() {
  const { user } = useAuth();
  const esAdmin = user?.rol === "administrador";
  const [miCaja, setMiCaja] = useState(null); // la caja que abrí yo
  const [abiertas, setAbiertas] = useState([]); // listado de cajas abiertas
  const [caja, setCaja] = useState(null); // detalle de la caja que se está viendo
  const [historial, setHistorial] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("actual");
  const [showAbrirModal, setShowAbrirModal] = useState(false);
  const [showCerrarModal, setShowCerrarModal] = useState(false);
  const [showMovimientoModal, setShowMovimientoModal] = useState(false);
  const [resumenCierre, setResumenCierre] = useState(null);
  const [expandedCaja, setExpandedCaja] = useState(null);
  const [busquedaHistorial, setBusquedaHistorial] = useState("");

  const miCajaAbierta = miCaja?.estado === "abierta";

  // Desde "Nueva venta" con la caja cerrada se llega con ?abrir=1: se abre la
  // ventana para abrir la caja y, al terminar, se vuelve a vender (?volver=…)
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [volverA] = useState(() => params.get("volver"));

  // Recarga el listado y, si se está viendo una caja, también su detalle
  const fetchData = async (idVista = caja?.id) => {
    try {
      const [mia, lista, hist] = await Promise.all([
        cajaService.getActual(),
        cajaService.getAbiertas(),
        cajaService.getHistorial(),
      ]);
      setMiCaja(mia);
      if (params.get("abrir") === "1") {
        if (mia?.estado !== "abierta") setShowAbrirModal(true);
        else if (volverA?.startsWith("/")) navigate(volverA);
        setParams({}, { replace: true });
      }
      setAbiertas(lista);
      setHistorial(hist);
      if (idVista) {
        const detalle =
          mia.id === idVista
            ? mia
            : await cajaService.getDetalle(idVista).catch(() => null);
        setCaja(detalle);
      }
    } catch (error) {
      toast.error("Error al cargar caja");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Desde "Nueva venta" con la caja cerrada se llega con ?abrir=1: se abre la
  // ventana para abrir la caja y, al terminar, se vuelve a vender (?volver=…)

  // Abre el detalle de una caja del listado (y opcionalmente una acción)
  const verCaja = async (c, accion) => {
    try {
      const detalle = await cajaService.getDetalle(c.id);
      setCaja(detalle);
      if (accion === "cerrar") setShowCerrarModal(true);
      if (accion === "movimiento") setShowMovimientoModal(true);
    } catch (error) {
      toast.error(mensajeError(error, "No se pudo abrir la caja"));
      fetchData(null);
    }
  };

  const volverAlListado = () => {
    setCaja(null);
    fetchData(null);
  };

  const cajaAbierta = !!caja && caja.estado === "abierta";

  const totalMovimientos = cajaAbierta
    ? (caja.movimientos || []).reduce(
        (acc, m) => (m.tipo === "ingreso" ? acc + m.monto : acc - m.monto),
        0,
      )
    : 0;

  const totalVentasHoy = caja?.total_ventas_hoy || 0;
  const saldoActual = cajaAbierta
    ? (caja.esperado_total ?? caja.monto_inicial + totalVentasHoy + totalMovimientos)
    : 0;
  const dolaresEnCaja = cajaAbierta ? caja.esperado_usd || 0 : 0;

  const historialFiltrado = historial
    .filter((c) => c.estado === "cerrada")
    .filter((c) => {
      if (!busquedaHistorial) return true;
      const texto = [
        c.fecha_apertura ? formatDateTime(c.fecha_apertura) : "",
        nombreSucursal(c.sucursal || "sucursal_1"),
        c.usuario_apertura_nombre,
        c.usuario_cierre_nombre,
      ].join(" ");
      return texto.toLowerCase().includes(busquedaHistorial.toLowerCase());
    });

  const tablaMov = useTabla(caja?.movimientos_completos || [], {
    porPagina: 15,
    ordenInicial: { campo: "fecha", dir: "desc" },
    accessors: {
      fecha: (m) => (m.fecha ? new Date(m.fecha).getTime() : null),
      monto: (m) => (m.tipo === "ingreso" ? m.monto : -m.monto),
    },
  });

  const tablaHist = useTabla(historialFiltrado, { porPagina: 10 });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {cajaAbierta && tab === "actual" && (
            <button type="button"
              onClick={volverAlListado}
              title="Volver al listado de cajas"
              className="p-2 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-lg transition"
            >
              <ArrowLeft size={20} />
            </button>
          )}
          <div>
            <h1 className="text-2xl font-bold text-gray-800">
              {cajaAbierta && tab === "actual"
                ? `Caja · ${nombreSucursal(caja.sucursal)}`
                : "Caja"}
            </h1>
            <p className="text-gray-500 text-sm mt-1">
              {cajaAbierta && tab === "actual"
                ? `Abierta por ${caja.usuario_apertura_nombre || "—"}${caja.es_mia ? " (vos)" : ""}`
                : `${abiertas.length} ${abiertas.length === 1 ? "caja abierta" : "cajas abiertas"}`}
            </p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          {cajaAbierta && tab === "actual" ? (
            <>
              {caja.es_mia && (
                <button type="button"
                  onClick={() => setShowMovimientoModal(true)}
                  className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition text-sm font-medium"
                >
                  <Plus size={18} />
                  Movimiento
                </button>
              )}
              {(caja.es_mia || esAdmin) && (
                <button type="button"
                  onClick={() => setShowCerrarModal(true)}
                  className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-xl hover:bg-red-700 transition text-sm font-medium"
                >
                  <Lock size={18} />
                  Cerrar Caja
                </button>
              )}
            </>
          ) : (
            !miCajaAbierta && (
              <button type="button"
                onClick={() => setShowAbrirModal(true)}
                className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-xl hover:bg-green-700 transition text-sm font-medium"
              >
                <Unlock size={18} />
                Abrir Caja
              </button>
            )
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 bg-gray-100 p-1 rounded-xl w-fit">
        <button type="button"
          onClick={() => setTab("actual")}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
            tab === "actual"
              ? "bg-white shadow text-gray-800"
              : "text-gray-500 hover:text-gray-700"
          }`}
        >
          Cajas abiertas
        </button>
        <button type="button"
          onClick={() => setTab("historial")}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
            tab === "historial"
              ? "bg-white shadow text-gray-800"
              : "text-gray-500 hover:text-gray-700"
          }`}
        >
          Historial
        </button>
      </div>

      {loading ? (
        <div className="text-center py-12 text-gray-500">Cargando...</div>
      ) : tab === "actual" ? (
        <div className="space-y-4">
          {!cajaAbierta ? (
            <ListadoCajas
              abiertas={abiertas}
              esAdmin={esAdmin}
              miCajaAbierta={miCajaAbierta}
              onAbrir={() => setShowAbrirModal(true)}
              onVer={verCaja}
            />
          ) : (
            <>
              {/* Cards resumen */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                  <p className="text-sm text-gray-500">Monto inicial</p>
                  <p className="text-2xl font-bold text-gray-800 mt-1">
                    {formatCurrency(caja.monto_inicial)}
                  </p>
                  {caja.monto_esperado_apertura != null &&
                    (Math.abs(caja.diferencia_apertura || 0) > 0.01 ? (
                      <p
                        className={`text-xs mt-1 font-medium ${
                          caja.diferencia_apertura > 0
                            ? "text-blue-600"
                            : "text-red-600"
                        }`}
                      >
                        Se esperaban {formatCurrency(caja.monto_esperado_apertura)} ·{" "}
                        {caja.diferencia_apertura > 0 ? "sobran" : "faltan"}{" "}
                        {formatCurrency(Math.abs(caja.diferencia_apertura))}
                      </p>
                    ) : (
                      <p className="text-xs mt-1 text-green-700 flex items-center gap-1">
                        <Check size={14} /> Coincide con lo dejado en el cierre anterior
                      </p>
                    ))}
                </div>
                <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                  <p className="text-sm text-gray-500">Ventas del día</p>
                  <p className="text-2xl font-bold text-green-700 mt-1">
                    {formatCurrency(totalVentasHoy)}
                  </p>
                </div>
                <div className="bg-blue-600 rounded-2xl p-6 shadow-sm">
                  <p className="text-sm text-blue-100">Saldo estimado</p>
                  <p className="text-2xl font-bold text-white mt-1">
                    {formatCurrency(saldoActual)}
                  </p>
                  {dolaresEnCaja > 0 && (
                    <p className="text-xs text-blue-100 mt-1">
                      Incluye {formatUSD(dolaresEnCaja)} en billetes
                    </p>
                  )}
                </div>
              </div>

              {/* Movimientos completos */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100">
                <div className="p-4 border-b border-gray-100">
                  <h3 className="font-semibold text-gray-800">
                    Movimientos del día
                  </h3>
                </div>
                {!caja.movimientos_completos ||
                caja.movimientos_completos.length === 0 ? (
                  <div className="text-center py-8 text-gray-500 text-sm">
                    No hay movimientos registrados
                  </div>
                ) : (
                  <>
                    {/* Desktop */}
                    <div className="hidden md:block">
                      <table className="w-full">
                        <thead className="bg-gray-50 border-b border-gray-100">
                          <tr>
                            <ThOrdenable campo="concepto" tabla={tablaMov} className="px-6 py-3">Concepto</ThOrdenable>
                            <ThOrdenable campo="descripcion" tabla={tablaMov} className="px-6 py-3">Descripción</ThOrdenable>
                            <ThOrdenable campo="metodo_pago" tabla={tablaMov} className="px-6 py-3">Método</ThOrdenable>
                            <ThOrdenable campo="monto" tabla={tablaMov} className="px-6 py-3">Monto</ThOrdenable>
                            <ThOrdenable campo="fecha" tabla={tablaMov} className="px-6 py-3">Fecha</ThOrdenable>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                          {tablaMov.filas.map((m, i) => (
                            <tr key={i} className="hover:bg-gray-50 transition-[background-color]">
                              <td className="col-centro px-6 py-3">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium ${
                                    m.concepto === "venta"
                                      ? "bg-blue-100 text-blue-700"
                                      : m.concepto === "reparacion"
                                        ? "bg-purple-100 text-purple-700"
                                        : m.tipo === "ingreso"
                                          ? "bg-green-100 text-green-700"
                                          : "bg-red-100 text-red-700"
                                  }`}
                                >
                                  {etiquetaConcepto(m)}
                                </span>
                              </td>
                              <td className="px-6 py-3 text-sm text-gray-700">
                                {m.descripcion}
                                {m.notas && (
                                  <span className="flex items-start gap-1 mt-0.5 text-xs text-amber-700 whitespace-pre-wrap break-words">
                                    <StickyNote size={12} className="mt-0.5 shrink-0" />
                                    {m.notas}
                                  </span>
                                )}
                              </td>
                              <td className="px-6 py-3 text-sm text-gray-600">
                                {m.metodo_pago && m.metodo_pago.includes(":")
                                  ? parsearMetodoPago(m.metodo_pago)
                                      .partes.map((p) => (p.monto ? `${p.metodo} ${p.monto}` : p.metodo))
                                      .join(" + ")
                                  : etiquetaMetodo(m.metodo_pago)}
                              </td>
                              <td
                                className={`col-num px-6 py-3 text-sm font-semibold ${
                                  m.tipo === "ingreso"
                                    ? "text-green-700"
                                    : "text-red-600"
                                }`}
                              >
                                {m.tipo === "ingreso" ? "+" : "-"}
                                {formatCurrency(m.monto)}
                                {m.monto_usd > 0 && (
                                  <span className="block text-xs font-normal text-gray-500">
                                    {formatUSD(m.monto_usd)}{" "}
                                    {m.tipo === "ingreso" ? "recibidos" : "devueltos"}
                                  </span>
                                )}
                              </td>
                              <td className="col-centro px-6 py-3 text-sm text-gray-500">
                                {m.fecha ? formatDateTime(m.fecha) : "-"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile */}
                    <div className="md:hidden divide-y divide-gray-100">
                      {tablaMov.filas.map((m, i) => (
                        <div
                          key={i}
                          className="p-4 flex items-center justify-between"
                        >
                          <div>
                            <div className="flex items-center gap-2 mb-1">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-lg text-xs font-medium ${
                                  m.concepto === "venta"
                                    ? "bg-blue-100 text-blue-700"
                                    : m.concepto === "reparacion"
                                      ? "bg-purple-100 text-purple-700"
                                      : m.tipo === "ingreso"
                                        ? "bg-green-100 text-green-700"
                                        : "bg-red-100 text-red-700"
                                }`}
                              >
                                {etiquetaConcepto(m)}
                              </span>
                            </div>
                            <p className="text-sm text-gray-700">
                              {m.descripcion}
                            </p>
                            {m.notas && (
                                  <span className="flex items-start gap-1 mt-0.5 text-xs text-amber-700 whitespace-pre-wrap break-words">
                                    <StickyNote size={12} className="mt-0.5 shrink-0" />
                                    {m.notas}
                                  </span>
                            )}
                            <p className="text-xs text-gray-500">
                              {m.fecha ? formatDateTime(m.fecha) : "-"}
                            </p>
                          </div>
                          <span
                            className={`text-sm font-bold ${
                              m.tipo === "ingreso"
                                ? "text-green-700"
                                : "text-red-600"
                            }`}
                          >
                            {m.tipo === "ingreso" ? "+" : "-"}
                            {formatCurrency(m.monto)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <Paginacion nombre={["movimiento", "movimientos"]}
                      total={tablaMov.total}
                      porPagina={tablaMov.porPagina}
                      paginaActual={tablaMov.pagina}
                      onChange={tablaMov.setPagina}
                      compacto
                    />
                  </>
                )}
              </div>
            </>
          )}
        </div>
      ) : (
        // Historial
        <div className="space-y-3">
          <div className="relative">
            <Search
              size={18}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
            />
            <input
              type="text"
              placeholder="Buscar por fecha, sucursal o persona..."
              value={busquedaHistorial}
              onChange={(e) => setBusquedaHistorial(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          {historial.filter((c) => c.estado === "cerrada").length === 0 ? (
            <div className="text-center py-12 text-gray-500">
              No hay cajas cerradas en el historial
            </div>
          ) : (
            tablaHist.filas.map((c, idx) => {
              const i = (tablaHist.pagina - 1) * tablaHist.porPagina + idx;
              return (
              <div
                key={i}
                className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden"
              >
                <div
                  className="p-4 flex items-center justify-between cursor-pointer hover:bg-gray-50"
                  onClick={() => setExpandedCaja(expandedCaja === i ? null : i)}
                >
                  <div className="flex items-center gap-4">
                    <div>
                      <p className="font-medium text-gray-800">
                        {c.fecha_apertura
                          ? formatDateTime(c.fecha_apertura)
                          : "-"}
                      </p>
                      <p className="text-xs text-gray-500">
                        {nombreSucursal(c.sucursal || "sucursal_1")} · Abrió: {c.usuario_apertura_nombre || "—"}
                      </p>
                      <p className="text-xs text-gray-500">
                        Cerrada: {c.fecha_cierre ? formatDateTime(c.fecha_cierre) : "-"}
                        {c.usuario_cierre_nombre ? ` por ${c.usuario_cierre_nombre}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-6">
                    <div className="text-right hidden sm:block">
                      <p className="text-xs text-gray-500">Ventas</p>
                      <p className="font-semibold text-green-700">
                        {formatCurrency(c.total_ventas || 0)}
                      </p>
                    </div>
                    <div className="text-right hidden sm:block">
                      <p className="text-xs text-gray-500">Diferencia</p>
                      <p
                        className={`font-semibold ${
                          (c.diferencia || 0) === 0
                            ? "text-gray-600"
                            : (c.diferencia || 0) > 0
                              ? "text-blue-600"
                              : "text-red-600"
                        }`}
                      >
                        {(c.diferencia || 0) >= 0 ? "+" : ""}
                        {formatCurrency(c.diferencia || 0)}
                      </p>
                    </div>
                    {expandedCaja === i ? (
                      <ChevronUp size={16} className="text-gray-500" />
                    ) : (
                      <ChevronDown size={16} className="text-gray-500" />
                    )}
                  </div>
                </div>

                {expandedCaja === i && (
                  <div className="border-t border-gray-100 p-4 space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="bg-gray-50 rounded-xl p-3">
                        <p className="text-xs text-gray-500">Monto inicial</p>
                        <p className="font-semibold text-gray-800">
                          {formatCurrency(c.monto_inicial)}
                        </p>
                      </div>
                      <div className="bg-gray-50 rounded-xl p-3">
                        <p className="text-xs text-gray-500">Total ventas</p>
                        <p className="font-semibold text-green-700">
                          {formatCurrency(c.total_ventas || 0)}
                        </p>
                      </div>
                      <div className="bg-gray-50 rounded-xl p-3">
                        <p className="text-xs text-gray-500">Monto esperado</p>
                        <p className="font-semibold text-gray-800">
                          {formatCurrency(c.monto_final_esperado || 0)}
                        </p>
                      </div>
                      <div className="bg-gray-50 rounded-xl p-3">
                        <p className="text-xs text-gray-500">Monto real</p>
                        <p className="font-semibold text-gray-800">
                          {formatCurrency(c.monto_final_real || 0)}
                        </p>
                      </div>
                    </div>

                    {(c.usd_esperado > 0 || c.usd_contado > 0) && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="bg-gray-50 rounded-xl p-3">
                          <p className="text-xs text-gray-500">Dólares esperados</p>
                          <p className="font-semibold text-gray-800">
                            {formatUSD(c.usd_esperado || 0)}
                          </p>
                        </div>
                        <div className="bg-gray-50 rounded-xl p-3">
                          <p className="text-xs text-gray-500">Dólares contados</p>
                          <p className="font-semibold text-gray-800">
                            {formatUSD(c.usd_contado || 0)}
                          </p>
                        </div>
                        <div className="bg-gray-50 rounded-xl p-3">
                          <p className="text-xs text-gray-500">Diferencia en dólares</p>
                          <p
                            className={`font-semibold ${
                              Math.abs(c.usd_diferencia || 0) < 0.01
                                ? "text-green-700"
                                : c.usd_diferencia > 0
                                  ? "text-blue-600"
                                  : "text-red-600"
                            }`}
                          >
                            {Math.abs(c.usd_diferencia || 0) < 0.01
                              ? "Sin diferencia"
                              : `${c.usd_diferencia > 0 ? "+" : "-"}${formatUSD(Math.abs(c.usd_diferencia))}`}
                          </p>
                        </div>
                      </div>
                    )}

                    {(c.monto_dejado != null ||
                      c.monto_esperado_apertura != null) && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {c.monto_esperado_apertura != null && (
                          <div className="bg-gray-50 rounded-xl p-3">
                            <p className="text-xs text-gray-500">
                              Esperado al abrir
                            </p>
                            <p className="font-semibold text-gray-800">
                              {formatCurrency(c.monto_esperado_apertura)}
                            </p>
                          </div>
                        )}
                        {c.monto_esperado_apertura != null && (
                          <div className="bg-gray-50 rounded-xl p-3">
                            <p className="text-xs text-gray-500">
                              Diferencia al abrir
                            </p>
                            <p
                              className={`font-semibold ${
                                Math.abs(c.diferencia_apertura || 0) < 0.01
                                  ? "text-green-700"
                                  : c.diferencia_apertura > 0
                                    ? "text-blue-600"
                                    : "text-red-600"
                              }`}
                            >
                              {Math.abs(c.diferencia_apertura || 0) < 0.01
                                ? "Sin diferencia"
                                : `${c.diferencia_apertura > 0 ? "+" : "-"}${formatCurrency(Math.abs(c.diferencia_apertura))}`}
                            </p>
                          </div>
                        )}
                        {c.monto_dejado != null && (
                          <div className="bg-gray-50 rounded-xl p-3">
                            <p className="text-xs text-gray-500">
                              Dejado en caja
                            </p>
                            <p className="font-semibold text-gray-800">
                              {formatCurrency(c.monto_dejado)}
                            </p>
                          </div>
                        )}
                        {c.monto_retirado != null && (
                          <div className="bg-gray-50 rounded-xl p-3">
                            <p className="text-xs text-gray-500">
                              Efectivo retirado
                            </p>
                            <p className="font-semibold text-gray-800">
                              {formatCurrency(c.monto_retirado)}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {(c.notas || c.notas_cierre) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {[["Nota de apertura", c.notas], ["Nota de cierre", c.notas_cierre]]
                          .filter(([, texto]) => texto)
                          .map(([titulo, texto]) => (
                            <div key={titulo} className="bg-amber-50 border border-amber-100 rounded-xl p-3">
                              <p className="flex items-center gap-1 text-xs text-amber-700 mb-0.5">
                                <StickyNote size={12} /> {titulo}
                              </p>
                              <p className="text-sm text-gray-800 whitespace-pre-wrap break-words">{texto}</p>
                            </div>
                          ))}
                      </div>
                    )}

                    {c.movimientos?.length > 0 && (
                      <div>
                        <p className="text-sm font-medium text-gray-700 mb-2">
                          Movimientos
                        </p>
                        <table className="w-full text-sm">
                          <thead className="bg-gray-50">
                            <tr>
                              <th className="text-left px-3 py-2 text-xs text-gray-500">
                                Tipo
                              </th>
                              <th className="text-left px-3 py-2 text-xs text-gray-500">
                                Motivo
                              </th>
                              <th className="text-left px-3 py-2 text-xs text-gray-500">
                                Monto
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {c.movimientos.map((m, j) => (
                              <tr key={j}>
                                <td className="col-centro px-3 py-2">
                                  <span
                                    className={`text-xs font-medium ${m.tipo === "ingreso" ? "text-green-700" : "text-red-600"}`}
                                  >
                                    {m.tipo === "ingreso"
                                      ? "Ingreso"
                                      : "Egreso"}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-gray-600">
                                  {grupoMovimiento(m) !== "manual" && (
                                    <span className="text-xs font-medium text-gray-500 mr-1">
                                      [{CONCEPTOS_MOV[grupoMovimiento(m)]}]
                                    </span>
                                  )}
                                  {m.motivo}
                                  {m.notas && (
                                  <span className="flex items-start gap-1 mt-0.5 text-xs text-amber-700 whitespace-pre-wrap break-words">
                                    <StickyNote size={12} className="mt-0.5 shrink-0" />
                                    {m.notas}
                                  </span>
                                )}
                                </td>
                                <td
                                  className={`col-num px-3 py-2 font-medium ${m.tipo === "ingreso" ? "text-green-700" : "text-red-600"}`}
                                >
                                  {m.tipo === "ingreso" ? "+" : "-"}
                                  {formatCurrency(m.monto)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
              );
            })
          )}
          <Paginacion nombre={["caja", "cajas"]}
            total={tablaHist.total}
            porPagina={tablaHist.porPagina}
            paginaActual={tablaHist.pagina}
            onChange={tablaHist.setPagina}
          />
        </div>
      )}

      {showAbrirModal && (
        <AbrirCajaModal
          onClose={() => setShowAbrirModal(false)}
          onSave={() => {
            setShowAbrirModal(false);
            if (volverA?.startsWith("/")) navigate(volverA);
            else fetchData();
          }}
        />
      )}
      {showCerrarModal && (
        <CerrarCajaModal
          caja={caja}
          onClose={() => setShowCerrarModal(false)}
          onSave={(result) => {
            setShowCerrarModal(false);
            setResumenCierre(result);
            setCaja(null);
            fetchData(null);
          }}
        />
      )}
      {showMovimientoModal && (
        <MovimientoModal
          onClose={() => setShowMovimientoModal(false)}
          onSave={() => {
            setShowMovimientoModal(false);
            fetchData();
          }}
        />
      )}
      {resumenCierre && (
        <ResumenCierre
          resultado={resumenCierre}
          onClose={() => setResumenCierre(null)}
        />
      )}
    </div>
  );
}
