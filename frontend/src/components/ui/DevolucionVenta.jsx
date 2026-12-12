import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { X, Undo2, Printer, MessageCircle, CheckCircle, Plus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { formatCurrency, formatDateTime, formatUSD, mensajeError, nombreSucursal } from "../../utils/helpers";
import {
  mediosDevolucion,
  nombreMetodo,
  resultadoCambio,
  devueltasPorItem,
  repartoSugerido,
  cotizacionDeVenta,
  textoPagos,
  textoDevolucion,
  precioPagado,
  filasDevueltos,
} from "../../utils/devoluciones";
import { cotizacionService } from "../../services/cotizacion.service";
import { confirmar } from "../../utils/confirmar";
import { ventasService } from "../../services/ventas.service";
import InputNumero from "./InputNumero";

const redondear = (n) => Math.round((n + 1e-9) * 100) / 100;

// Filas editables a partir de un reparto: en dólares se edita la cantidad de dólares
const aFilas = (pagos) => pagos.map((p) => ({ metodo: p.metodo, valor: p.metodo === "usd" ? p.usd : p.monto }));

export default function DevolucionModal({ venta, cliente, onClose, onHecha }) {
  const METODOS_DEVOLUCION = mediosDevolucion(!!venta.cliente_id);
  // Por producto: cuántas se devuelven, si vuelven al stock y qué IMEI
  const [filas, setFilas] = useState(() => filasDevueltos(venta));
  const [montoManual, setMontoManual] = useState(null);
  // Medios: null = los mismos con que pagó (en proporción); si no, los elegidos a mano
  const [medios, setMedios] = useState(null);
  const [cotizacionHoy, setCotizacionHoy] = useState(null);
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);

  const cambiar = (i, cambios) => setFilas((f) => f.map((x, j) => (j === i ? { ...x, ...cambios } : x)));
  const calculado =
    Math.round(filas.reduce((s, f, i) => s + precioPagado(venta, venta.items[i]) * f.cantidad, 0) * 100) / 100;
  // Tope: lo que pagó por las unidades elegidas (nunca más de lo que queda de la venta)
  const maximo = Math.round(Math.min(calculado, venta.total - (venta.total_devuelto || 0)) * 100) / 100;
  const monto = montoManual != null ? Math.min(montoManual, maximo) : maximo;
  const elegidas = filas.reduce((s, f) => s + f.cantidad, 0);

  // Dólares: a la cotización de la venta (si no se cobró en dólares, a la de hoy)
  const cotVenta = cotizacionDeVenta(venta);
  useEffect(() => {
    if (cotVenta) return;
    cotizacionService
      .get()
      .then((c) => setCotizacionHoy(c?.disponible ? c.venta : null))
      .catch(() => {});
  }, [cotVenta]);
  const cotizacion = cotVenta || cotizacionHoy;

  const sugerido = useMemo(() => repartoSugerido(venta, monto), [venta, monto]);
  // Lo que se va a devolver por cada medio, en pesos (y en dólares)
  const pagos =
    medios == null
      ? sugerido
      : medios
          .filter((m) => m.valor > 0)
          .map((m) =>
            m.metodo === "usd"
              ? { metodo: "usd", usd: m.valor, monto: cotizacion ? redondear(m.valor * cotizacion) : 0 }
              : { metodo: m.metodo, monto: m.valor },
          );
  const repartido = redondear(pagos.reduce((s, p) => s + p.monto, 0));
  const hayUsd = pagos.some((p) => p.metodo === "usd");
  const tolerancia = 0.01 + (hayUsd && cotizacion ? cotizacion * 0.005 : 0);
  const diferencia = redondear(monto - repartido);
  const cuadra = Math.abs(diferencia) <= tolerancia;
  const metodosRepetidos = medios != null && new Set(medios.map((m) => m.metodo)).size !== medios.length;

  // Al cambiar el medio se conserva el importe (pasado a dólares o a pesos)
  const cambioDeMedio = (m, metodo) => {
    const pesos = m.metodo === "usd" ? (cotizacion ? m.valor * cotizacion : 0) : m.valor;
    return { metodo, valor: metodo === "usd" ? (cotizacion ? redondear(pesos / cotizacion) : 0) : redondear(pesos) };
  };
  const cambiarMedio = (i, cambios) => setMedios((ms) => ms.map((m, j) => (j === i ? { ...m, ...cambios } : m)));
  const agregarMedio = () => {
    const usados = new Set(medios.map((m) => m.metodo));
    const libre = METODOS_DEVOLUCION.find((m) => !usados.has(m.value))?.value;
    if (!libre) return;
    // El nuevo medio arranca con lo que falta repartir
    const falta = Math.max(0, diferencia);
    const valor = libre === "usd" ? (cotizacion ? redondear(falta / cotizacion) : 0) : falta;
    setMedios([...medios, { metodo: libre, valor }]);
  };

  const registrar = async (e) => {
    e.preventDefault();
    if (!elegidas) return toast.error("Elegí qué productos se devuelven");
    if (!(monto >= 0) || monto > maximo + 0.01)
      return toast.error(`El monto a devolver tiene que estar entre $0 y ${formatCurrency(maximo)} (lo que pagó por esas unidades)`);
    if (!motivo.trim()) return toast.error("Escribí el motivo de la devolución");
    if (metodosRepetidos) return toast.error("Hay un medio cargado dos veces");
    if (hayUsd && !cotizacion) return toast.error("Para devolver en dólares tiene que estar cargado el valor del dólar");
    if (monto > 0 && !cuadra)
      return toast.error(
        diferencia > 0
          ? `Lo repartido entre los medios no da el monto a devolver: faltan ${formatCurrency(diferencia)}`
          : `Lo repartido entre los medios no da el monto a devolver: sobran ${formatCurrency(-diferencia)}`,
      );
    const detalle = filas
      .map((f, i) =>
        f.cantidad
          ? `${f.cantidad} × ${venta.items[i].nombre_producto}${f.vuelveStock ? "" : " (no vuelve al stock)"}`
          : null,
      )
      .filter(Boolean)
      .join(", ");
    const ok = await confirmar({
      titulo: "Registrar devolución",
      mensaje: `¿Estás seguro de que querés devolver ${formatCurrency(monto)}${pagos.length ? ` (${textoPagos(pagos)})` : ""}?`,
      detalle: `${detalle}. Sale de la caja abierta de ${nombreSucursal(venta.sucursal)}.`,
      textoConfirmar: "Sí, registrar la devolución",
    });
    if (!ok) return;
    setEnviando(true);
    try {
      const res = await ventasService.devolver(venta._id, {
        items: filas
          .map((f, i) => ({ indice: i, cantidad: f.cantidad, vuelve_stock: f.vuelveStock, imeis: f.imeis }))
          .filter((x) => x.cantidad > 0),
        // En dólares se manda la cantidad de dólares
        pagos: monto > 0 ? pagos.map((p) => ({ metodo: p.metodo, monto: p.metodo === "usd" ? p.usd : p.monto })) : [],
        monto,
        motivo: motivo.trim(),
      });
      toast.success(`Devolución ${res.numero} registrada`);
      onHecha(res.devolucion);
    } catch (error) {
      toast.error(mensajeError(error, "No se pudo registrar la devolución"));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <form
        onSubmit={registrar}
        className="bg-white rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto shadow-xl"
        role="dialog"
        aria-labelledby="titulo-devolucion"
      >
        <div className="flex items-center justify-between p-6 border-b border-gray-100">
          <div>
            <h2 id="titulo-devolucion" className="text-lg font-semibold text-gray-800">
              Devolución de la venta {venta.numero_venta}
            </h2>
            <p className="text-sm text-gray-500">
              {formatDateTime(venta.fecha)} · {nombreSucursal(venta.sucursal)}
              {cliente ? ` · ${cliente.nombre} ${cliente.apellido || ""}` : ""}
            </p>
          </div>
          <button type="button" data-cerrar onClick={onClose} aria-label="Cerrar" className="p-2 hover:bg-gray-100 rounded-lg">
            <X size={18} className="text-gray-500" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <ElegirDevueltos
            venta={venta}
            filas={filas}
            onCambiar={cambiar}
            titulo="¿Qué se devuelve?"
          />

          <div className="sm:w-1/2">
            <label className="block">
              <span className="block text-xs font-medium text-gray-600 mb-1">Monto a devolver</span>
              <InputNumero
                value={monto}
                onChange={(v) => setMontoManual(v === "" ? null : v)}
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm text-right focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <span className="block text-xs text-gray-500 mt-1">
                Lo que pagó por esas unidades: {formatCurrency(maximo)}. Se puede devolver menos, no más.
                {montoManual != null && (
                  <button type="button" onClick={() => setMontoManual(null)} className="ml-1 text-blue-600 hover:underline">
                    Usar el calculado
                  </button>
                )}
              </span>
            </label>
          </div>

          {monto > 0 && (
            <div className="rounded-xl border border-gray-200 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-gray-600">Se devuelve en</p>
                {medios == null ? (
                  <button
                    type="button"
                    onClick={() => setMedios(aFilas(sugerido.length ? sugerido : [{ metodo: "efectivo", monto }]))}
                    className="text-xs text-blue-600 hover:underline"
                  >
                    Devolver con otro medio
                  </button>
                ) : (
                  <button type="button" onClick={() => setMedios(null)} className="text-xs text-blue-600 hover:underline">
                    Volver a los medios con que pagó
                  </button>
                )}
              </div>
              {medios == null ? (
                <>
                  <ul className="text-sm text-gray-800 space-y-0.5">
                    {sugerido.map((p) => (
                      <li key={p.metodo} className="flex justify-between gap-3">
                        <span>{nombreMetodo(p.metodo)}</span>
                        <span className="font-medium">
                          {p.metodo === "usd" ? `${formatUSD(p.usd)} (= ${formatCurrency(p.monto)})` : formatCurrency(p.monto)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-gray-500">
                    Por los mismos medios con que pagó{sugerido.length > 1 ? ", en proporción a lo que pagó con cada uno" : ""}.
                  </p>
                </>
              ) : (
                <>
                  {medios.map((m, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <select
                        value={m.metodo}
                        onChange={(e) => cambiarMedio(i, cambioDeMedio(m, e.target.value))}
                        aria-label={`Medio ${i + 1}`}
                        className="flex-1 min-w-0 px-2 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        {METODOS_DEVOLUCION.map((op) => (
                          <option
                            key={op.value}
                            value={op.value}
                            disabled={op.value !== m.metodo && medios.some((x) => x.metodo === op.value)}
                          >
                            {op.label}
                          </option>
                        ))}
                      </select>
                      <span className="text-xs text-gray-500 w-8 text-right">{m.metodo === "usd" ? "US$" : "$"}</span>
                      <InputNumero
                        value={m.valor}
                        onChange={(v) => cambiarMedio(i, { valor: v === "" ? 0 : v })}
                        aria-label={`Monto en ${nombreMetodo(m.metodo).toLowerCase()}`}
                        className="w-32 px-2 py-1.5 border border-gray-300 rounded-lg text-sm text-right focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setMedios(medios.filter((_, j) => j !== i))}
                        disabled={medios.length === 1}
                        aria-label={`Quitar ${nombreMetodo(m.metodo).toLowerCase()}`}
                        className="p-1.5 text-gray-400 hover:text-red-600 disabled:opacity-30"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                  {medios.some((m) => m.metodo === "usd") && (
                    <p className="text-xs text-gray-500">
                      {cotizacion
                        ? `Dólar a ${formatCurrency(cotizacion)}${cotVenta ? " (el de la venta)" : " (el de hoy)"}.`
                        : "No hay valor del dólar cargado: no se puede devolver en dólares."}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {medios.length < METODOS_DEVOLUCION.length ? (
                      <button type="button" onClick={agregarMedio} className="text-xs text-blue-600 hover:underline flex items-center gap-1">
                        <Plus size={13} /> Agregar otro medio
                      </button>
                    ) : (
                      <span />
                    )}
                    <span className={`text-xs font-medium ${cuadra ? "text-green-700" : "text-red-600"}`} role="status">
                      {cuadra
                        ? `Repartido: ${formatCurrency(monto)} ✓`
                        : diferencia > 0
                          ? `Faltan ${formatCurrency(diferencia)}`
                          : `Sobran ${formatCurrency(-diferencia)}`}
                    </span>
                  </div>
                </>
              )}
            </div>
          )}

          <label className="block">
            <span className="block text-xs font-medium text-gray-600 mb-1">Motivo de la devolución *</span>
            <input
              type="text"
              required
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej.: no le funcionó, se equivocó de modelo..."
              className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </label>
          <p className="text-xs text-gray-500">
            El dinero sale de la caja abierta de hoy de {nombreSucursal(venta.sucursal)}. La venta original no se modifica: queda anotada la devolución.
          </p>
        </div>

        <div className="flex gap-3 p-6 border-t border-gray-100">
          <button type="button" data-cerrar onClick={onClose} className="flex-1 py-2 border border-gray-300 text-gray-700 rounded-xl text-sm hover:bg-gray-50">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={enviando || !elegidas}
            className="flex-1 py-2 bg-orange-600 text-white rounded-xl text-sm font-medium hover:bg-orange-700 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <Undo2 size={16} /> {enviando ? "Registrando..." : `Devolver ${formatCurrency(monto)}`}
          </button>
        </div>
      </form>
    </div>
  );
}

// Productos de la venta que entrega el cliente (devolución o cambio):
// cantidad (o IMEI) y si vuelven al stock
export function ElegirDevueltos({ venta, filas, onCambiar, titulo }) {
  const devueltas = useMemo(() => devueltasPorItem(venta), [venta]);
  const imeisYaDevueltos = useMemo(
    () => new Set((venta.devoluciones || []).flatMap((d) => d.items.flatMap((i) => i.imeis || []))),
    [venta],
  );
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-gray-700">{titulo}</p>
      {venta.items.map((item, i) => {
        const quedan = item.cantidad - devueltas[i];
        const f = filas[i];
        const imeisDisponibles = (item.imeis || []).filter((x) => !imeisYaDevueltos.has(x));
        return (
          <div key={i} className={`rounded-xl border p-3 ${f.cantidad ? "border-blue-300 bg-blue-50/40" : "border-gray-200"}`}>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-800">{item.nombre_producto}</p>
                <p className="text-xs text-gray-500">
                  Vendidas: {item.cantidad}
                  {devueltas[i] > 0 && ` · ya devueltas: ${devueltas[i]}`} · pagó {formatCurrency(precioPagado(venta, item))} c/u
                </p>
              </div>
              {quedan <= 0 ? (
                <span className="text-xs text-gray-500">Ya se devolvió todo</span>
              ) : item.imeis?.length ? null : (
                <label className="flex items-center gap-2 text-sm text-gray-600">
                  Entrega
                  <InputNumero
                    value={f.cantidad}
                    decimales={0}
                    max={quedan}
                    onChange={(v) => onCambiar(i, { cantidad: Math.max(0, Math.min(quedan, parseInt(v, 10) || 0)) })}
                    aria-label={`Unidades de ${item.nombre_producto} que entrega`}
                    className="w-20 px-2 py-1.5 border border-gray-300 rounded-lg text-sm text-right focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <span className="text-xs text-gray-400">de {quedan}</span>
                </label>
              )}
            </div>
            {quedan > 0 && item.imeis?.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {imeisDisponibles.map((imei) => (
                  <label key={imei} className="flex items-center gap-1.5 text-xs font-mono bg-white border border-gray-200 rounded-lg px-2 py-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={f.imeis.includes(imei)}
                      onChange={(e) => {
                        const imeis = e.target.checked ? [...f.imeis, imei] : f.imeis.filter((x) => x !== imei);
                        onCambiar(i, { imeis, cantidad: imeis.length });
                      }}
                    />
                    IMEI {imei}
                  </label>
                ))}
              </div>
            )}
            {f.cantidad > 0 && (
              <label className="mt-2 flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={f.vuelveStock}
                  onChange={(e) => onCambiar(i, { vuelveStock: e.target.checked })}
                  className="w-4 h-4 text-blue-600"
                />
                Vuelve al stock (está en condiciones de venderse)
                {!f.vuelveStock && <span className="text-xs text-amber-700">· vino fallado: no se suma al stock</span>}
              </label>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Después de registrar: imprimir el comprobante o mandarlo por WhatsApp
export function DevolucionRegistrada({ devolucion, onImprimir, onWhatsApp, onClose }) {
  const [hecho, setHecho] = useState({});
  const opcion = (que, icono, texto, accion, color) => (
    <button
      type="button"
      onClick={() => {
        setHecho((h) => ({ ...h, [que]: true }));
        accion();
      }}
      className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border text-sm font-medium transition ${
        hecho[que] ? "border-gray-200 bg-gray-50 text-gray-500" : "border-gray-200 hover:bg-gray-50 text-gray-800"
      }`}
    >
      <span className={hecho[que] ? "text-green-600" : color}>{hecho[que] ? <CheckCircle size={18} /> : icono}</span>
      {texto}
      {hecho[que] && <span className="ml-auto text-xs font-normal">Listo</span>}
    </button>
  );
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-40 p-4">
      <div className="bg-white rounded-2xl w-full max-w-sm shadow-xl p-6 space-y-4" role="dialog" aria-labelledby="devolucion-registrada">
        <div className="text-center space-y-1">
          <CheckCircle size={40} className="mx-auto text-green-600" />
          <h2 id="devolucion-registrada" className="text-lg font-semibold text-gray-800">
            {devolucion.tipo === "cambio"
              ? `Cambio ${devolucion.numero} registrado`
              : `Devolución ${devolucion.numero} registrada`}
          </h2>
          <p className="text-sm text-gray-500">
            {devolucion.tipo === "cambio"
              ? `${resultadoCambio(devolucion)}.`
              : `Se devolvieron ${textoDevolucion(devolucion)}.`}
          </p>
        </div>
        <div className="space-y-2">
          {opcion("imprimir", <Printer size={18} />, "Imprimir comprobante", onImprimir, "text-blue-600")}
          {opcion("whatsapp", <MessageCircle size={18} />, "Enviar por WhatsApp", onWhatsApp, "text-green-600")}
        </div>
        <button data-cerrar type="button" onClick={onClose} className="w-full py-2 bg-blue-600 text-white rounded-xl text-sm font-medium hover:bg-blue-700">
          Listo
        </button>
      </div>
    </div>
  );
}

// Devoluciones y cambios de una venta (en su detalle)
export function ListaDevoluciones({ venta, onImprimir }) {
  if (!venta.devoluciones?.length) return null;
  const hayCambios = venta.devoluciones.some((d) => d.tipo === "cambio");
  const hayDevoluciones = venta.devoluciones.some((d) => d.tipo !== "cambio");
  return (
    <div className="rounded-xl border border-orange-200 bg-orange-50/50 p-4 space-y-3">
      <p className="text-sm font-semibold text-orange-800">
        {hayCambios && hayDevoluciones ? "Devoluciones y cambios" : hayCambios ? "Cambios" : "Devoluciones"}
        {hayDevoluciones && ` · total devuelto ${formatCurrency(venta.total_devuelto || 0)}`}
      </p>
      {venta.devoluciones.map((d) => {
        const esCambio = d.tipo === "cambio";
        return (
          <div key={d.numero} className="text-sm text-gray-700 border-t border-orange-100 pt-2 first:border-0 first:pt-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium">
                {esCambio ? "Cambio" : "Devolución"} {d.numero}
              </span>
              <span className="text-gray-500">{formatDateTime(d.fecha)}</span>
              <span>{esCambio ? resultadoCambio(d) : textoDevolucion(d)}</span>
              {d.usuario_nombre && <span className="text-gray-500">· {d.usuario_nombre}</span>}
              {onImprimir && (
                <button type="button" onClick={() => onImprimir(d)} className="ml-auto text-xs text-blue-600 hover:underline flex items-center gap-1">
                  <Printer size={13} /> Comprobante
                </button>
              )}
            </div>
            <p className="text-xs text-gray-600">
              {esCambio ? "Entregó: " : ""}
              {d.items
                .map((i) => `${i.cantidad} × ${i.nombre_producto}${i.vuelve_stock ? "" : " (no volvió al stock)"}`)
                .join(", ")}
            </p>
            {esCambio && (
              <p className="text-xs text-gray-600">
                Se llevó:{" "}
                {(d.cambio?.items || [])
                  .map((i) => `${i.cantidad} × ${i.nombre_producto}${i.variante_nombre ? ` (${i.variante_nombre})` : ""}`)
                  .join(", ")}
                {d.cambio?.venta_id && (
                  <>
                    {" · "}
                    <Link to={`/ventas/${d.cambio.venta_id}`} className="text-blue-600 hover:underline">
                      venta {d.cambio.numero_venta}
                    </Link>
                  </>
                )}
              </p>
            )}
            {d.motivo && <p className="text-xs text-gray-600">Motivo: {d.motivo}</p>}
          </div>
        );
      })}
    </div>
  );
}
