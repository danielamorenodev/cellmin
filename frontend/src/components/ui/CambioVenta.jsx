import { useEffect, useMemo, useState } from "react";
import { X, Repeat, Minus, Plus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import {
  formatCurrency,
  formatDateTime,
  formatUSD,
  imeiValido,
  mensajeError,
  METODOS_PAGO,
  nombreSucursal,
  normalizarImei,
  stockEn,
} from "../../utils/helpers";
import {
  cotizacionDeVenta,
  filasDevueltos,
  mediosDevolucion,
  nombreMetodo,
  precioPagado,
  repartoSugerido,
  textoPagos,
} from "../../utils/devoluciones";
import {
  cobroSimple,
  descuentoOpcional,
  fraccionConDescuento,
  recargoPlan,
  redondear,
  textoPct,
  useConfigCobro,
} from "../../utils/cobro";
import { ElegirDevueltos } from "./DevolucionVenta";
import SelectorProducto from "./SelectorProducto";
import SelectorCliente from "./SelectorCliente";
import NuevoClienteModal from "./NuevoClienteModal";
import CamposTarjeta from "./CamposTarjeta";
import CasillaDescuento from "./CasillaDescuento";
import InputNumero from "./InputNumero";
import { confirmar } from "../../utils/confirmar";
import { ventasService } from "../../services/ventas.service";
import { productosService } from "../../services/productos.service";
import { clientesService } from "../../services/clientes.service";
import { useTarjetas } from "../../hooks/useTarjetas";
import { useCotizacion } from "../../hooks/useCotizacion";

const CAMPO =
  "w-full px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500";

// Cambio: el cliente entrega productos de la venta y se lleva otros. Lo
// entregado vale lo que pagó por eso; lo nuevo se cobra a precio de lista de
// hoy (el mismo cálculo que el servidor, en registrar_cambio):
// - si vale lo mismo o más, paga la diferencia con un medio (con su descuento);
// - si vale menos, la diferencia se le devuelve o le queda como saldo a favor.
export default function CambioModal({ venta, cliente, onClose, onHecho }) {
  const [filas, setFilas] = useState(() => filasDevueltos(venta));
  const [productos, setProductos] = useState([]);
  const [nuevos, setNuevos] = useState([]); // {key, producto, variante, cantidad, imeis}
  const [pago, setPago] = useState({ metodo: "efectivo", monto: "", tarjeta_id: "", cuotas: 1 });
  const [destino, setDestino] = useState("devolver");
  const [medioDevolucion, setMedioDevolucion] = useState(null); // null = los mismos con que pagó
  const [clientes, setClientes] = useState([]);
  const [clienteId, setClienteId] = useState(venta.cliente_id || "");
  const [nuevoCliente, setNuevoCliente] = useState(null);
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  // Una clave por cambio: un doble click no lo registra dos veces
  const [clave] = useState(() =>
    typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
  );
  const cfg = useConfigCobro();
  const tarjetas = useTarjetas();
  const cotizacion = useCotizacion();
  const sucursal = venta.sucursal || "sucursal_1";

  useEffect(() => {
    productosService.getAll().then(setProductos).catch(() => toast.error("No se pudieron cargar los productos"));
    if (!venta.cliente_id) clientesService.getAll().then(setClientes).catch(() => {});
  }, [venta.cliente_id]);

  const cambiarFila = (i, cambios) => setFilas((f) => f.map((x, j) => (j === i ? { ...x, ...cambios } : x)));

  // ── Lo que entrega: lo que pagó por eso (crédito) y su precio de lista ──
  const pagado = filas.reduce((s, f, i) => s + precioPagado(venta, venta.items[i]) * f.cantidad, 0);
  const credito = redondear(Math.min(pagado, venta.total - (venta.total_devuelto || 0)));
  const listaEntregado = redondear(filas.reduce((s, f, i) => s + venta.items[i].precio_unitario * f.cantidad, 0));
  const entrega = filas.reduce((s, f) => s + f.cantidad, 0);

  // ── Lo que se lleva, a precio de hoy ──
  const precioDe = (n) => (n.variante ? n.variante.precio_venta : n.producto.precio_venta) || 0;
  const stockDe = (n) => stockEn(n.variante || n.producto, sucursal);
  const items = nuevos.map((n) => ({ subtotal: precioDe(n) * n.cantidad, sin_descuento: !!n.producto.sin_descuento_medio }));
  const listaNuevo = redondear(items.reduce((s, i) => s + i.subtotal, 0));
  const fraccion = fraccionConDescuento(items);

  const agregar = (producto, variante) => {
    const key = variante ? `${producto.id}-${variante.nombre}` : producto.id;
    const existente = nuevos.find((n) => n.key === key);
    const stock = stockEn(variante || producto, sucursal);
    if ((existente?.cantidad || 0) + 1 > stock) return toast.error(`Solo hay ${stock} en ${nombreSucursal(sucursal)}`);
    if (existente) return cantidad(key, existente.cantidad + 1);
    setNuevos((l) => [...l, { key, producto, variante, cantidad: 1, imeis: producto.pide_imei ? [""] : [] }]);
  };
  const cantidad = (key, n) =>
    setNuevos((l) =>
      l
        .map((x) =>
          x.key === key
            ? {
                ...x,
                cantidad: n,
                imeis: x.producto.pide_imei ? Array.from({ length: n }, (_, i) => x.imeis[i] ?? "") : [],
              }
            : x,
        )
        .filter((x) => x.cantidad > 0),
    );
  const cambiarImei = (key, i, texto) =>
    setNuevos((l) =>
      l.map((x) => (x.key === key ? { ...x, imeis: x.imeis.map((v, j) => (j === i ? normalizarImei(texto).slice(0, 15) : v)) } : x)),
    );
  const problemaImei = nuevos
    .filter((n) => n.producto.pide_imei)
    .map((n) =>
      n.imeis.some((x) => !x)
        ? `Falta el IMEI de ${n.producto.nombre}`
        : n.imeis.some((x) => !imeiValido(x))
          ? `Hay un IMEI inválido en ${n.producto.nombre}`
          : null,
    )
    .find(Boolean);

  // ── El resultado (igual que el servidor) ──
  const masCaro = listaNuevo > listaEntregado + 0.005;
  const masBarato = listaNuevo < listaEntregado - 0.005;
  const aplicado = masBarato && listaEntregado > 0 ? redondear((credito * listaNuevo) / listaEntregado) : credito;
  const sobrante = masBarato ? redondear(credito - aplicado) : 0;
  const objetivo = masCaro ? redondear(listaNuevo - listaEntregado) : 0;
  const esUSD = pago.metodo === "usd";
  const cobro = cobroSimple(objetivo, pago.metodo, cfg, recargoPlan(pago, tarjetas), fraccion, pago.aplicar_descuento);
  const aPagar = masCaro ? cobro.cobrado : 0;
  const total = redondear(aplicado + aPagar);
  // En dólares: los recibidos (por defecto, lo justo) y el vuelto en pesos
  const usdNecesarios = esUSD ? Math.ceil((cotizacion.aUSD(aPagar) ?? 0) * 100 - 1e-9) / 100 : 0;
  const usdRecibidos = esUSD ? (pago.monto === "" ? usdNecesarios : Number(pago.monto) || 0) : 0;
  const vueltoUSD = esUSD ? redondear((cotizacion.aPesos(usdRecibidos) ?? 0) - aPagar) : 0;

  // Devolución de la diferencia: por los medios con que pagó lo que entrega
  const ventaTrasCambio = useMemo(
    () => ({ ...venta, devoluciones: [...(venta.devoluciones || []), { pagos: repartoSugerido(venta, aplicado) }] }),
    [venta, aplicado],
  );
  const sugerido = useMemo(() => repartoSugerido(ventaTrasCambio, sobrante), [ventaTrasCambio, sobrante]);
  const cotVenta = cotizacionDeVenta(venta) || cotizacion.venta;
  const pagosDevolucion =
    medioDevolucion == null
      ? sugerido
      : [
          medioDevolucion === "usd"
            ? { metodo: "usd", usd: cotVenta ? redondear(sobrante / cotVenta) : 0, monto: sobrante }
            : { metodo: medioDevolucion, monto: sobrante },
        ];

  const faltaTarjeta =
    masCaro && (pago.metodo === "debito" || pago.metodo === "credito") && tarjetas.some((t) => t[pago.metodo]) && !pago.tarjeta_id;
  const faltaUSD = masCaro && esUSD && (!cotizacion.disponible || vueltoUSD < -0.01);
  const faltaCliente = masBarato && destino === "saldo" && !clienteId;
  const listo = entrega > 0 && nuevos.length > 0 && !problemaImei && !faltaTarjeta && !faltaUSD && !faltaCliente && cfg.cargado !== false;

  const registrar = async (e) => {
    e.preventDefault();
    if (!entrega) return toast.error("Elegí qué entrega el cliente");
    if (!nuevos.length) return toast.error("Elegí qué se lleva el cliente");
    if (problemaImei) return toast.error(problemaImei);
    if (faltaTarjeta) return toast.error("Elegí la tarjeta con la que paga la diferencia");
    if (faltaUSD) return toast.error("Los dólares recibidos no alcanzan");
    if (faltaCliente) return toast.error("Para dejar saldo a favor elegí el cliente");
    if (!motivo.trim()) return toast.error("Escribí el motivo del cambio");
    const resultado = masCaro
      ? `Paga la diferencia: ${formatCurrency(aPagar)} en ${nombreMetodo(pago.metodo).toLowerCase()}`
      : masBarato
        ? destino === "saldo"
          ? `Le queda ${formatCurrency(sobrante)} de saldo a favor`
          : `Se le devuelven ${textoPagos(pagosDevolucion)}`
        : "Sin diferencia de precio";
    const ok = await confirmar({
      titulo: "Registrar cambio",
      mensaje: `¿Estás seguro de que querés registrar el cambio? ${resultado}.`,
      detalle: `Entrega ${entrega} ${entrega === 1 ? "unidad" : "unidades"} y se lleva ${nuevos.reduce((s, n) => s + n.cantidad, 0)}. Queda registrado en la venta ${venta.numero_venta} y en una venta nueva.`,
      textoConfirmar: "Sí, registrar el cambio",
    });
    if (!ok) return;
    setEnviando(true);
    try {
      const res = await ventasService.cambiar(venta._id, {
        items_devueltos: filas
          .map((f, i) => ({ indice: i, cantidad: f.cantidad, vuelve_stock: f.vuelveStock, imeis: f.imeis }))
          .filter((x) => x.cantidad > 0),
        items_nuevos: nuevos.map((n) => ({
          producto_id: n.producto.id,
          variante_nombre: n.variante?.nombre || null,
          cantidad: n.cantidad,
          ...(n.producto.pide_imei ? { imeis: n.imeis } : {}),
        })),
        motivo: motivo.trim(),
        total,
        pagos: masCaro
          ? [
              {
                metodo: pago.metodo,
                monto: esUSD ? usdRecibidos : 0,
                tarjeta_id: pago.tarjeta_id || null,
                cuotas: pago.metodo === "credito" ? Number(pago.cuotas) || 1 : null,
                aplicar_descuento: descuentoOpcional(pago.metodo, cfg.ajustes) && !!pago.aplicar_descuento,
              },
            ]
          : null,
        diferencia: masBarato ? destino : null,
        pagos_devolucion:
          masBarato && destino === "devolver" && medioDevolucion != null
            ? pagosDevolucion.map((p) => ({ metodo: p.metodo, monto: p.metodo === "usd" ? p.usd : p.monto }))
            : null,
        cliente_id: venta.cliente_id || clienteId || null,
        clave_idempotencia: clave,
      });
      toast.success(
        res.venta_nueva?.vuelto > 0
          ? `Cambio ${res.numero} registrado. Vuelto: ${formatCurrency(res.venta_nueva.vuelto)}`
          : `Cambio ${res.numero} registrado`,
      );
      const actualizada = await ventasService.getById(venta._id).catch(() => null);
      onHecho(actualizada, actualizada?.devoluciones?.find((d) => d.numero === res.numero));
    } catch (error) {
      toast.error(mensajeError(error, "No se pudo registrar el cambio"));
    } finally {
      setEnviando(false);
    }
  };

  const fila = (texto, valor, clase = "text-gray-700") => (
    <div className={`flex justify-between gap-3 text-sm ${clase}`}>
      <span>{texto}</span>
      <span className="font-medium whitespace-nowrap">{valor}</span>
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <form
        onSubmit={registrar}
        className="bg-white rounded-2xl w-full max-w-5xl h-[92vh] shadow-xl flex flex-col overflow-hidden"
        role="dialog"
        aria-labelledby="titulo-cambio"
      >
        <div className="shrink-0 flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div>
            <h2 id="titulo-cambio" className="text-lg font-semibold text-gray-800">
              Cambio en la venta {venta.numero_venta}
            </h2>
            <p className="text-sm text-gray-500">
              {formatDateTime(venta.fecha)} · {nombreSucursal(sucursal)}
              {cliente ? ` · ${cliente.nombre} ${cliente.apellido || ""}` : ""}
            </p>
          </div>
          <button type="button" data-cerrar onClick={onClose} aria-label="Cerrar" className="p-2 hover:bg-gray-100 rounded-lg">
            <X size={18} className="text-gray-500" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden lg:grid lg:grid-cols-2">
          <div className="min-h-0 p-6 space-y-5 lg:overflow-y-auto lg:border-r border-gray-100">
            <ElegirDevueltos venta={venta} filas={filas} onCambiar={cambiarFila} titulo="¿Qué entrega el cliente?" />

            <div className="space-y-3">
              <p className="text-sm font-medium text-gray-700">¿Qué se lleva?</p>
              <SelectorProducto productos={productos} sucursal={sucursal} exigirStock mostrarPrecio onElegir={agregar} />
              {nuevos.map((n) => (
                <div key={n.key} className="rounded-xl border border-blue-300 bg-blue-50/40 p-3 space-y-2">
                  <div className="flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-800 line-clamp-2 break-words">{n.producto.nombre}</p>
                      {n.variante && <p className="text-xs text-gray-600">{n.variante.nombre}</p>}
                      <p className="text-xs text-gray-500">
                        {formatCurrency(precioDe(n))} c/u · stock {stockDe(n)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => cantidad(n.key, n.cantidad - 1)}
                        aria-label="Una unidad menos"
                        className="w-7 h-7 bg-gray-200 rounded-lg hover:bg-gray-300 flex items-center justify-center"
                      >
                        <Minus size={12} />
                      </button>
                      <span className="w-8 text-center text-sm font-medium">{n.cantidad}</span>
                      <button
                        type="button"
                        disabled={n.cantidad >= stockDe(n)}
                        onClick={() => cantidad(n.key, n.cantidad + 1)}
                        aria-label="Una unidad más"
                        className="w-7 h-7 bg-gray-200 rounded-lg hover:bg-gray-300 disabled:opacity-40 flex items-center justify-center"
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                    <span className="text-sm font-semibold text-gray-700 w-24 text-right">
                      {formatCurrency(precioDe(n) * n.cantidad)}
                    </span>
                    <button
                      type="button"
                      onClick={() => cantidad(n.key, 0)}
                      aria-label={`Quitar ${n.producto.nombre}`}
                      className="p-1 text-gray-500 hover:text-red-600"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  {n.imeis.map((imei, i) => (
                    <label key={i} className="flex items-center gap-2">
                      <span className="text-xs font-medium text-gray-600 shrink-0 w-20">
                        IMEI{n.cantidad > 1 ? ` ${i + 1}` : ""}
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={imei}
                        placeholder="15 números (escanealo de la caja)"
                        onChange={(e) => cambiarImei(n.key, i, e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                        className={`flex-1 min-w-0 px-2 py-1 text-sm font-mono border rounded-lg focus:outline-none focus:ring-2 ${
                          imei.length === 15 && !imeiValido(imei)
                            ? "border-red-400 focus:ring-red-400"
                            : imeiValido(imei)
                              ? "border-green-500 focus:ring-green-500"
                              : "border-gray-300 focus:ring-blue-500"
                        }`}
                      />
                    </label>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="min-h-0 p-6 space-y-4 lg:overflow-y-auto">
            <div className="bg-gray-50 rounded-xl p-4 space-y-1.5">
              <p className="text-sm font-medium text-gray-700 mb-1">Resumen</p>
              {fila("Lo que entrega (precio de lista)", formatCurrency(listaEntregado), "text-gray-600")}
              {fila("Lo que pagó por eso", formatCurrency(credito))}
              {fila("Lo que se lleva (precio de lista de hoy)", formatCurrency(listaNuevo))}
              {entrega > 0 && nuevos.length > 0 && (
                <div className="border-t border-gray-200 pt-2 mt-2">
                  {masCaro &&
                    fila(
                      `Paga la diferencia (${formatCurrency(objetivo)} de lista${cobro.pct ? ` ${textoPct(cobro.pct)}` : ""})`,
                      formatCurrency(aPagar),
                      "text-gray-900 font-semibold",
                    )}
                  {masBarato && fila("Diferencia a favor del cliente", formatCurrency(sobrante), "text-green-700 font-semibold")}
                  {!masCaro && !masBarato && fila("Sin diferencia de precio", formatCurrency(0), "text-gray-700")}
                </div>
              )}
            </div>

            {entrega > 0 && nuevos.length > 0 && masCaro && (
              <div className="bg-gray-50 rounded-xl p-4 space-y-3">
                <p className="text-sm font-medium text-gray-700">Cómo paga la diferencia</p>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={pago.metodo}
                    onChange={(e) => setPago({ metodo: e.target.value, monto: "", tarjeta_id: "", cuotas: 1 })}
                    aria-label="Medio de pago"
                    className={CAMPO}
                  >
                    {METODOS_PAGO.filter((m) => m.value !== "usd" || cotizacion.disponible).map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  {esUSD && (
                    <InputNumero
                      value={pago.monto === "" ? usdNecesarios : pago.monto}
                      onChange={(v) => setPago({ ...pago, monto: v })}
                      aria-label="Dólares recibidos"
                      className={`${CAMPO} text-right`}
                    />
                  )}
                  <CamposTarjeta
                    pago={pago}
                    tarjetas={tarjetas}
                    cobrado={aPagar}
                    onChange={(datos) => setPago({ ...pago, ...datos })}
                    className="col-span-2"
                  />
                  <CasillaDescuento
                    pago={pago}
                    ajustes={cfg.ajustes}
                    onChange={(v) => setPago({ ...pago, aplicar_descuento: v })}
                    className="col-span-2"
                  />
                </div>
                {esUSD && (
                  <p className="text-xs text-gray-500">
                    {formatUSD(usdRecibidos)} = {formatCurrency(cotizacion.aPesos(usdRecibidos) ?? 0)} (dólar{" "}
                    {formatCurrency(cotizacion.venta || 0)})
                    {vueltoUSD > 0.005 && <span className="text-green-700"> · Vuelto en pesos: {formatCurrency(vueltoUSD)}</span>}
                    {vueltoUSD < -0.01 && <span className="text-red-600"> · No alcanza</span>}
                  </p>
                )}
              </div>
            )}

            {entrega > 0 && nuevos.length > 0 && masBarato && (
              <div className="bg-gray-50 rounded-xl p-4 space-y-3">
                <p className="text-sm font-medium text-gray-700">¿Qué se hace con la diferencia?</p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    ["devolver", "Se le devuelve"],
                    ["saldo", "Queda saldo a favor"],
                  ].map(([valor, texto]) => (
                    <label
                      key={valor}
                      className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-sm cursor-pointer ${
                        destino === valor ? "border-blue-500 bg-blue-50 text-blue-800" : "border-gray-200 bg-white text-gray-700"
                      }`}
                    >
                      <input type="radio" name="destino" checked={destino === valor} onChange={() => setDestino(valor)} />
                      {texto}
                    </label>
                  ))}
                </div>
                {destino === "devolver" ? (
                  <div className="space-y-2">
                    <select
                      value={medioDevolucion ?? ""}
                      onChange={(e) => setMedioDevolucion(e.target.value || null)}
                      aria-label="Medio de devolución"
                      className={CAMPO}
                    >
                      <option value="">Por los mismos medios con que pagó</option>
                      {mediosDevolucion(false).map((m) => (
                        <option key={m.value} value={m.value}>
                          Todo en {m.label.toLowerCase()}
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-gray-600">
                      Se devuelve {textoPagos(pagosDevolucion)}. Sale de la caja abierta de {nombreSucursal(sucursal)}.
                    </p>
                  </div>
                ) : venta.cliente_id ? (
                  <p className="text-xs text-gray-600">
                    Le quedan {formatCurrency(sobrante)} a favor{cliente ? ` a ${cliente.nombre}` : ""}, para usar en otra compra.
                  </p>
                ) : (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-gray-600">La venta no tiene cliente: elegilo</span>
                      <button type="button" onClick={() => setNuevoCliente("")} className="text-xs text-blue-600 font-medium">
                        + Nuevo cliente
                      </button>
                    </div>
                    <SelectorCliente clientes={clientes} value={clienteId} onChange={setClienteId} onNuevo={setNuevoCliente} />
                  </div>
                )}
              </div>
            )}

            <label className="block">
              <span className="block text-sm font-medium text-gray-700 mb-1">Motivo del cambio *</span>
              <input
                type="text"
                required
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Ej.: no le quedó, se equivocó de modelo..."
                className={CAMPO}
              />
            </label>
            <p className="text-xs text-gray-500">
              Lo entregado vuelve al stock (salvo lo que vino fallado) y lo nuevo sale del stock de {nombreSucursal(sucursal)}.
              Queda anotado en esta venta y se registra una venta nueva con lo que se lleva.
            </p>
          </div>
        </div>

        <div className="shrink-0 flex gap-3 px-6 py-4 border-t border-gray-100">
          <button type="button" data-cerrar onClick={onClose} className="flex-1 py-2 border border-gray-300 text-gray-700 rounded-xl text-sm hover:bg-gray-50">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={enviando || !listo}
            className="flex-1 py-2 bg-blue-600 text-white rounded-xl text-sm font-medium hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <Repeat size={16} />
            {enviando ? "Registrando..." : masCaro ? `Registrar cambio — cobrar ${formatCurrency(aPagar)}` : "Registrar cambio"}
          </button>
        </div>
      </form>
      {nuevoCliente != null && (
        <NuevoClienteModal
          inicial={nuevoCliente}
          onClose={() => setNuevoCliente(null)}
          onSave={(c) => {
            setClientes((l) => [...l, c]);
            setClienteId(c.id);
            setNuevoCliente(null);
          }}
        />
      )}
    </div>
  );
}
