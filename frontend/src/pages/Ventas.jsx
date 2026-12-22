import { cajaService } from "../services/caja.service";
import InputNumero from "../components/ui/InputNumero";
import { useState, useEffect, useRef, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Plus,
  Search,
  ShoppingCart,
  ChevronDown,
  ChevronUp,
  X,
  PlusCircle,
  Filter,
  ExternalLink,
  Printer,
  Trash2,
  Eye,
  Ban,
  Minus,
  Mail,
  MessageCircle,
  CheckCircle,
  Lock,
  Unlock,
  Undo2,
  Repeat,
} from "lucide-react";
import { ventasService } from "../services/ventas.service";
import { productosService } from "../services/productos.service";
import { clientesService } from "../services/clientes.service";
import toast from "react-hot-toast";
import AvisoRango from "../components/ui/AvisoRango";
import { confirmar } from "../utils/confirmar";
import PrecioUSD from "../components/ui/PrecioUSD";
import { useCotizacion } from "../hooks/useCotizacion";
import { useSucursales } from "../hooks/useSucursales";
import MenuAcciones from "../components/ui/MenuAcciones";
import {
  formatCurrency,
  formatDateTime,
  imeiValido,
  METODOS_PAGO,
  minimoEn,
  normalizarImei,
  nombreSucursal,
  parsearMetodoPago,
  stockEn,
  MEDIOS_UNICOS, mensajeError, fechaLocal, SUCURSALES, coincideCodigo, normalCodigo, precioCambiado } from "../utils/helpers";
import PrecioEditable from "../components/ui/PrecioEditable";
import CamposTarjeta from "../components/ui/CamposTarjeta";
import CasillaDescuento from "../components/ui/CasillaDescuento";
import {
  useConfigCobro,
  cobroSimple,
  calcularMixto,
  descuentoOpcional,
  montoParaCubrir,
  recargoPlan,
  factorMedio,
  fraccionConDescuento,
  textoPct,
  nombreMedio,
  invalidarConfigCobro,
} from "../utils/cobro";
import { useTarjetas } from "../hooks/useTarjetas";
import { usePersonal } from "../hooks/usePersonal";
import { useAuth } from "../context/AuthContext";
import Paginacion from "../components/ui/Paginacion";
import ThOrdenable from "../components/ui/ThOrdenable";
import SelectorCliente from "../components/ui/SelectorCliente";
import NuevoClienteModal from "../components/ui/NuevoClienteModal";
import { useTabla } from "../hooks/useTabla";
import TicketVenta from "../components/ui/TicketVenta";
import DetalleVenta from "../components/ui/DetalleVenta";
import DevolucionModal, { DevolucionRegistrada, ListaDevoluciones } from "../components/ui/DevolucionVenta";
import CambioModal from "../components/ui/CambioVenta";
import { desgloseCambio, estadoVenta, imprimirDevolucion, quedaParaDevolver } from "../utils/devoluciones";
import { useEmailConfigurado, preferenciaEmail, avisarEnvio } from "../hooks/useEmail";
import { CampoEnviarEmail, EnviarEmailModal } from "../components/ui/EnvioEmail";
import EnviarWhatsApp from "../components/ui/EnviarWhatsApp";
import { mensajeTicket, mensajeDevolucion } from "../utils/whatsapp";

function estadoStock(stock, minimo) {
  if (stock <= 0) return "agotado";
  if (minimo > 0 && stock <= minimo) return "bajo";
  return "ok";
}

function ChipStock({ stock, minimo }) {
  const estado = estadoStock(stock, minimo);
  const estilos = {
    ok: "bg-green-50 text-green-700",
    bajo: "bg-yellow-50 text-yellow-700",
    agotado: "bg-red-50 text-red-600",
  };
  const texto = {
    ok: `Stock: ${stock}`,
    bajo: `Stock bajo: ${stock}`,
    agotado: "Agotado",
  };
  return (
    <span
      className={`px-2 py-0.5 rounded-md text-xs font-medium whitespace-nowrap ${estilos[estado]}`}
    >
      {texto[estado]}
    </span>
  );
}

function OpcionBusqueda({ opcion, activa, enCarrito, onElegir, onHover }) {
  const agotado = opcion.stock <= 0;
  return (
    <button
      type="button"
      role="option"
      aria-selected={activa}
      disabled={agotado}
      data-activa={activa ? "1" : undefined}
      onMouseDown={(e) => e.preventDefault()}
      onMouseEnter={onHover}
      onClick={onElegir}
      className={`w-full flex items-center gap-3 px-3 py-2 text-left transition ${
        agotado
          ? "bg-gray-50 cursor-not-allowed"
          : activa
            ? "bg-blue-50"
            : "bg-white hover:bg-gray-50"
      }`}
    >
      <div className="flex-1 min-w-0">
        <p
          className={`text-sm font-medium line-clamp-2 break-words ${agotado ? "text-gray-500" : "text-gray-800"}`}
          title={opcion.nombre}
        >
          {opcion.producto.nombre}
        </p>
        {opcion.variante && <p className="text-xs text-gray-500 break-words">{opcion.variante.nombre}</p>}
        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
          <span
            className={`text-sm font-semibold ${agotado ? "text-gray-500" : "text-gray-700"}`}
          >
            {formatCurrency(opcion.precio)}
          </span>
          <PrecioUSD pesos={opcion.precio} />
          <ChipStock stock={opcion.stock} minimo={opcion.minimo} />
        </div>
      </div>
      {enCarrito > 0 && (
        <span className="px-1.5 rounded bg-blue-600 text-white text-xs">
          ×{enCarrito}
        </span>
      )}
    </button>
  );
}

// "sucursal" es la de la caja del usuario: de ahí sale el stock y ahí entra la venta
function NuevaVentaModal({ onClose, onSave, sucursal }) {
  const { user } = useAuth();
  const [productos, setProductos] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [nuevoCliente, setNuevoCliente] = useState(null); // null = cerrado; texto buscado
  const [search, setSearch] = useState("");
  const [carrito, setCarrito] = useState([]);
  const [form, setForm] = useState({
    cliente_id: "",
    notas: "",
    sucursal,
  });
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const buscadorRef = useRef(null);
  const listaRef = useRef(null);
  const cfgCobro = useConfigCobro();
  const [pagoMixto, setPagoMixto] = useState(false);
  const [pagos, setPagos] = useState([{ metodo: "efectivo", monto: 0 }]);
  const tarjetas = useTarjetas();
  // Ticket por email (opcional, recuerda la última elección)
  const emailConfigurado = useEmailConfigurado();
  const [enviarEmail, setEnviarEmail] = useState(() => preferenciaEmail.leer("venta"));
  const [emailDestino, setEmailDestino] = useState("");
  // Quién vendió: por defecto el usuario conectado; se puede elegir otro
  // vendedor de la sucursal (por ejemplo, si cobra el cajero)
  const personal = usePersonal();
  const vendedores = personal.filter(
    (p) =>
      ["vendedor", "cajero", "administrador"].includes(p.rol) &&
      (!sucursal || p.rol === "administrador" || p.sucursales?.includes(sucursal)),
  );
  const [vendedorId, setVendedorId] = useState(
    ["vendedor", "cajero", "administrador"].includes(user?.rol) ? user?.id || "" : "",
  );
  const [loading, setLoading] = useState(false);
  // Una clave por formulario abierto + bloqueo inmediato: un doble click no duplica la venta
  const claveVenta = useRef(
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const enviando = useRef(false);
  const [montoEditado, setMontoEditado] = useState(false);
  const cotizacion = useCotizacion();
  // Saldo a favor del cliente elegido (de un cambio o una devolución)
  const [usarSaldo, setUsarSaldo] = useState(false);

  useEffect(() => {
    Promise.all([productosService.getAll(), clientesService.getAll()]).then(
      ([prods, clients]) => {
        setProductos(prods);
        setClientes(clients);
      },
    );
  }, []);

  const termino = search.trim().toLowerCase();
  const LIMITE_LISTA = 30;

  // Opciones del combo: cada producto simple y cada variante es una opción
  const opciones = useMemo(() => {
    if (!termino) return [];
    const out = [];
    for (const p of productos) {
      if (p.activo === false) continue;
      const coincideProducto =
        p.nombre.toLowerCase().includes(termino) ||
        coincideCodigo(p.codigo_barras, termino) ||
        coincideCodigo(p.sku, termino);
      if (p.tiene_variantes) {
        for (const v of p.variantes || []) {
          const coincideVariante =
            v.nombre?.toLowerCase().includes(termino) ||
            coincideCodigo(v.sku, termino) ||
            coincideCodigo(v.codigo_barras, termino);
          if (coincideProducto || coincideVariante) {
            out.push({
              key: `${p.id}-${v.nombre}`,
              producto: p,
              variante: v,
              nombre: `${p.nombre} — ${v.nombre}`,
              precio: v.precio_venta,
              stock: stockEn(v, sucursal),
              minimo: minimoEn(v, sucursal),
            });
          }
        }
      } else if (coincideProducto) {
        out.push({
          key: p.id,
          producto: p,
          variante: null,
          nombre: p.nombre,
          precio: p.precio_venta,
          stock: stockEn(p, sucursal),
          minimo: minimoEn(p, sucursal),
        });
      }
    }
    return out;
  }, [productos, termino, sucursal]);
  const opcionesVisibles = opciones.slice(0, LIMITE_LISTA);

  const elegirOpcion = (o) => {
    if (!o) return;
    agregarAlCarrito(o.producto, o.variante);
    setSearch("");
    setActivo(0);
    setAbierto(false);
    buscadorRef.current?.focus();
  };

  // Enter en el buscador: un código exacto (lector de código de barras o SKU)
  // agrega ese producto o variante; si no, la opción resaltada del combo
  const agregarPorCodigo = (e) => {
    if (!termino) return;
    const c = normalCodigo(termino);
    const igual = (x) => normalCodigo(x.codigo_barras) === c || normalCodigo(x.sku) === c;
    for (const p of productos) {
      if (p.activo === false) continue;
      if (!p.tiene_variantes && igual(p)) {
        return elegirOpcion({ producto: p, variante: null });
      }
      const v = p.variantes?.find(igual);
      if (v) return elegirOpcion({ producto: p, variante: v });
    }
    const opcion = opcionesVisibles[activo] || opcionesVisibles[0];
    if (opcion) return elegirOpcion(opcion);
    toast.error(`No hay ningún producto con el nombre o código «${search.trim()}»`);
    // Lo escrito queda seleccionado: el próximo escaneo lo reemplaza
    e?.currentTarget?.select();
  };

  // Mantiene visible la opción resaltada al navegar con el teclado
  useEffect(() => {
    listaRef.current
      ?.querySelector('[data-activa="1"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [activo, abierto]);

  const cantidadEnCarrito = (producto, variante = null) =>
    carrito.find(
      (i) =>
        i.key === (variante ? `${producto.id}-${variante.nombre}` : producto.id),
    )?.cantidad || 0;

  const agregarAlCarrito = (producto, variante = null) => {
    const key = variante ? `${producto.id}-${variante.nombre}` : producto.id;
    const stockDisponible = stockEn(variante || producto, sucursal);
    const existente = carrito.find((item) => item.key === key);

    if (stockDisponible <= 0) {
      toast.error("Sin stock disponible");
      return;
    }

    if (existente) {
      if (existente.cantidad + 1 > stockDisponible) {
        toast.error(`Solo hay ${stockDisponible} unidades disponibles`);
        return;
      }
      setCarrito(
        carrito.map((item) =>
          item.key === key
            ? {
                ...item,
                cantidad: item.cantidad + 1,
                subtotal: (item.cantidad + 1) * (Number(item.precio_unitario) || 0),
                imeis: ajustarImeis(item, item.cantidad + 1),
              }
            : item,
        ),
      );
    } else {
      const precio = variante ? variante.precio_venta : producto.precio_venta;
      setCarrito([
        ...carrito,
        {
          key,
          producto_id: producto.id,
          variante_nombre: variante?.nombre || null,
          nombre_producto: variante
            ? `${producto.nombre} — ${variante.nombre}`
            : producto.nombre,
          nombre_base: producto.nombre,
          cantidad: 1,
          precio_unitario: precio,
          precio_lista: precio,
          subtotal: precio,
          stock_disponible: stockDisponible,
          pide_imei: !!producto.pide_imei,
          sin_descuento: !!producto.sin_descuento_medio,
          imeis: producto.pide_imei ? [""] : undefined,
        },
      ]);
    }
  };

  // Celulares: un campo de IMEI por unidad; al cambiar la cantidad se conservan los ya cargados
  const ajustarImeis = (item, cantidad) =>
    item.pide_imei
      ? Array.from({ length: cantidad }, (_, i) => item.imeis?.[i] ?? "")
      : undefined;

  const cambiarImei = (key, indice, texto) =>
    setCarrito((actual) =>
      actual.map((i) =>
        i.key === key
          ? { ...i, imeis: i.imeis.map((x, n) => (n === indice ? normalizarImei(texto).slice(0, 15) : x)) }
          : i,
      ),
    );

  // Problemas con los IMEI del carrito (vacío, inválido o repetido)
  const todosLosImeis = carrito.flatMap((i) => (i.pide_imei ? i.imeis : []));
  const imeiRepetido = (imei) =>
    imei && todosLosImeis.filter((x) => x === imei).length > 1;
  const problemaImei = carrito
    .filter((i) => i.pide_imei)
    .map((i) => {
      if (i.imeis.some((x) => !x)) return `Falta el IMEI de ${i.nombre_producto}`;
      if (i.imeis.some((x) => !imeiValido(x)))
        return `Hay un IMEI inválido en ${i.nombre_producto}`;
      if (i.imeis.some(imeiRepetido)) return "Hay un IMEI cargado dos veces";
      return null;
    })
    .find(Boolean);

  const actualizarCantidad = (key, cantidad) => {
    if (cantidad <= 0) {
      setCarrito(carrito.filter((item) => item.key !== key));
      return;
    }
    const item = carrito.find((i) => i.key === key);
    if (item && cantidad > item.stock_disponible) {
      toast.error(`Solo hay ${item.stock_disponible} unidades disponibles`);
      return;
    }
    setCarrito(
      carrito.map((i) =>
        i.key === key
          ? {
              ...i,
              cantidad,
              subtotal: cantidad * (Number(i.precio_unitario) || 0),
              imeis: ajustarImeis(i, cantidad),
            }
          : i,
      ),
    );
  };

  // Precio cambiado a mano para esta venta: pasa a ser su precio de lista
  // (el descuento o recargo del medio de pago se calcula sobre él)
  const cambiarPrecio = (key, valor) =>
    setCarrito((actual) =>
      actual.map((i) =>
        i.key === key
          ? { ...i, precio_unitario: valor, subtotal: (Number(valor) || 0) * i.cantidad }
          : i,
      ),
    );

  const fijarCantidad = (key, texto) => {
    const n = parseInt(texto, 10);
    if (Number.isNaN(n) || n < 1) return;
    actualizarCantidad(key, n);
  };

  const quitarDelCarrito = (key) =>
    setCarrito(carrito.filter((item) => item.key !== key));

  // Precio de lista. Cada medio aplica su descuento o recargo (Medios de
  // pago; en crédito, el del plan) sobre la parte de la lista que cubre.
  const subtotal = carrito.reduce((acc, item) => acc + item.subtotal, 0);
  const fraccion = fraccionConDescuento(carrito);
  // El saldo a favor cubre esa parte del precio de lista; los medios, el resto
  const saldoCliente = clientes.find((c) => c.id === form.cliente_id)?.saldo_a_favor || 0;
  const saldoUsado = usarSaldo ? Math.round(Math.min(saldoCliente, subtotal) * 100) / 100 : 0;
  const lista = Math.round((subtotal - saldoUsado) * 100) / 100;
  const sinCobro = saldoUsado > 0 && lista <= 0.005;

  // Con medio "dólares" el monto de la línea es en US$. Todo se compara en
  // pesos con la cotización del dólar; lo que sobra es el vuelto.
  const esUSD = (p) => p.metodo === "usd";
  const pesosDe = (p) =>
    esUSD(p)
      ? (cotizacion.aPesos(parseFloat(p.monto) || 0) ?? 0)
      : parseFloat(p.monto) || 0;
  // Pesos -> monto de la línea (los dólares se redondean hacia arriba al centavo)
  const desdePesos = (metodo, pesos) =>
    metodo === "usd"
      ? Math.ceil((cotizacion.aUSD(pesos) ?? 0) * 100 - 1e-9) / 100
      : Math.round(pesos * 100) / 100;
  // Lo que cobra un medio para cubrir "base" de lista (en la moneda de la línea)
  const montoDeLinea = (p, base) =>
    desdePesos(p.metodo, montoParaCubrir(base, p.metodo, cfgCobro, recargoPlan(p, tarjetas), fraccion, p.aplicar_descuento));

  const hayUSD = pagos.some(esUSD);
  const sinCotizacion = hayUSD && !cotizacion.disponible;
  const unico = pagos[0];
  const esCobroEnEfectivo = !pagoMixto && (unico?.metodo === "efectivo" || unico?.metodo === "usd");

  // aCobrar: lo que se cobra con los medios; totalACobrar: más el saldo a favor usado
  let aCobrar, vuelto = null, faltaCobrar = null, mixtoExcede = false, ajusteMedio, textoAjuste, mixto = null;
  if (sinCobro) {
    aCobrar = 0;
    ajusteMedio = 0;
    textoAjuste = "Sin descuento";
  } else if (!pagoMixto) {
    const simple = cobroSimple(lista, unico.metodo, cfgCobro, recargoPlan(unico, tarjetas), fraccion, unico.aplicar_descuento);
    aCobrar = simple.cobrado;
    ajusteMedio = Math.round((simple.cobrado - lista) * 100) / 100;
    // Se muestra el % configurado; si hay productos sin descuento, se aclara
    // (el descuento en efectivo, solo si se marcó)
    const configurado =
      unico.metodo === "credito" || (descuentoOpcional(unico.metodo, cfgCobro.ajustes) && !unico.aplicar_descuento)
        ? simple.pct
        : Number(cfgCobro.ajustes[unico.metodo]) || 0;
    const parcial = configurado < 0 && fraccion < 1;
    textoAjuste = configurado
      ? `${unico.metodo === "credito" ? "Recargo tarjeta" : nombreMedio(unico.metodo)} ${textoPct(configurado)}${
          parcial ? (fraccion > 0 ? " (no aplica a todo)" : " (no aplica)") : ""
        }`
      : "Sin descuento";
    if (esCobroEnEfectivo) {
      const diferencia = pesosDe(unico) - aCobrar;
      if (diferencia > 0.005) vuelto = Math.round(diferencia * 100) / 100;
      if (diferencia < -0.01) faltaCobrar = -diferencia;
    }
  } else {
    mixto = calcularMixto(lista, pagos.map((p) => ({ ...p, pesos: pesosDe(p) })), cfgCobro, tarjetas, fraccion);
    aCobrar = mixto.total;
    ajusteMedio = Math.round((mixto.total - lista) * 100) / 100;
    textoAjuste = "Descuentos y recargos";
    if (mixto.vuelto > 0) vuelto = mixto.vuelto;
    if (mixto.estado === "falta") faltaCobrar = mixto.falta;
    mixtoExcede = mixto.estado === "sobra";
  }
  const totalACobrar = Math.round((aCobrar + saldoUsado) * 100) / 100;
  const faltaTarjeta = !sinCobro && pagos.some(
    (p) =>
      (p.metodo === "debito" || p.metodo === "credito") &&
      tarjetas.some((t) => t[p.metodo]) &&
      !p.tarjeta_id,
  );

  // Un solo medio en efectivo o dólares: lo recibido arranca en lo que hay que cobrar
  useEffect(() => {
    const p = pagos[0];
    if (!pagoMixto && (p?.metodo === "efectivo" || p?.metodo === "usd") && !montoEditado) {
      const sugerido = desdePesos(p.metodo, aCobrar);
      if (sugerido !== p.monto) setPagos([{ ...p, monto: sugerido }]);
    }
  }, [aCobrar, pagoMixto, pagos[0]?.metodo, montoEditado, cotizacion.venta]);

  const puedeConfirmar =
    carrito.length > 0 &&
    !loading &&
    faltaCobrar === null &&
    !mixtoExcede &&
    !sinCotizacion &&
    !faltaTarjeta &&
    !!vendedorId &&
    !problemaImei;

  // Pago mixto con 2 medios: al cambiar uno, el otro se completa con lo que falta cubrir
  const autocompletar = (nuevos, index) => {
    if (!pagoMixto || nuevos.length !== 2) return nuevos;
    const otro = index === 0 ? 1 : 0;
    const { f } = factorMedio(
      nuevos[index].metodo,
      cfgCobro.ajustes,
      recargoPlan(nuevos[index], tarjetas),
      fraccion,
      nuevos[index].aplicar_descuento,
    );
    const resto = Math.max(0, lista - pesosDe(nuevos[index]) / f);
    const copia = [...nuevos];
    copia[otro] = { ...copia[otro], monto: montoDeLinea(copia[otro], resto) };
    return copia;
  };

  const handlePagoChange = (index, field, value) => {
    if (!pagoMixto) {
      if (field === "monto") setMontoEditado(true);
      if (field === "metodo") setMontoEditado(false);
    }
    let newPagos = [...pagos];
    const anterior = newPagos[index];
    newPagos[index] = { ...anterior, [field]: value };
    // Al cambiar de medio se vuelve a elegir la tarjeta y el descuento opcional
    if (field === "metodo") {
      newPagos[index].tarjeta_id = "";
      newPagos[index].cuotas = 1;
      newPagos[index].aplicar_descuento = false;
    }
    // Si se cambia entre dólares y otro medio, se conserva el valor en pesos
    if (field === "metodo" && esUSD(anterior) !== (value === "usd")) {
      newPagos[index].monto = pagoMixto ? desdePesos(value, pesosDe(anterior)) : 0;
    }
    if (field === "monto" || field === "metodo") newPagos = autocompletar(newPagos, index);
    setPagos(newPagos);
  };

  // Tarjeta, cuotas o descuento en efectivo: cambia el ajuste, y el otro medio se ajusta
  const cambiarTarjeta = (index, datos) =>
    setPagos(autocompletar(pagos.map((p, i) => (i === index ? { ...p, ...datos } : p)), index));

  // Pago mixto: se pueden sumar más medios. Efectivo y dólares, una sola vez.
  const usadoEnOtro = (metodo, index) =>
    MEDIOS_UNICOS.includes(metodo) && pagos.some((p, i) => i !== index && p.metodo === metodo);
  const agregarPago = () => {
    const libre = ["transferencia", "debito", "credito", "efectivo"].find(
      (m) => !usadoEnOtro(m, -1),
    );
    const resto = mixto ? Math.max(0, mixto.falta) : 0;
    const nuevo = { metodo: libre, monto: 0, tarjeta_id: "", cuotas: 1 };
    setPagos([...pagos, { ...nuevo, monto: montoDeLinea(nuevo, resto) }]);
  };
  const quitarPago = (index) => setPagos(pagos.filter((_, i) => i !== index));

  const togglePagoMixto = (value) => {
    setMontoEditado(false);
    setPagoMixto(value);
    setPagos(
      value
        ? [
            { metodo: "efectivo", monto: 0 },
            { metodo: "transferencia", monto: 0 },
          ]
        : [{ metodo: "efectivo", monto: 0 }],
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (carrito.length === 0) {
      toast.error("Agregá al menos un producto");
      return;
    }
    if (problemaImei) {
      toast.error(problemaImei);
      return;
    }
    const sinPrecio = carrito.find((i) => !(Number(i.precio_unitario) > 0));
    if (sinPrecio) {
      toast.error(`Falta el precio de ${sinPrecio.nombre_producto}`);
      return;
    }
    if (!puedeConfirmar) {
      toast.error("Revisá el pago: no coincide con el total a cobrar");
      return;
    }
    const conEmail = emailConfigurado && enviarEmail;
    if (conEmail && !emailDestino.trim()) {
      toast.error("Escribí el email al que se envía el ticket");
      return;
    }
    if (enviando.current) return;
    enviando.current = true; // evita un segundo envío mientras se pregunta
    const unidades = carrito.reduce((acc, i) => acc + (Number(i.cantidad) || 0), 0);
    const seguro = await confirmar({
      titulo: "Confirmar venta",
      mensaje: `¿Estás seguro de que querés registrar la venta por ${formatCurrency(totalACobrar)}?`,
      detalle: `${unidades} ${unidades === 1 ? "unidad" : "unidades"} · ${
        clientes.find((c) => c.id === form.cliente_id)
          ? `Cliente: ${clientes.find((c) => c.id === form.cliente_id).nombre}`
          : "Consumidor final"
      }${saldoUsado > 0 ? ` · Saldo a favor usado: ${formatCurrency(saldoUsado)}` : ""}`,
      textoConfirmar: "Sí, registrar la venta",
    });
    if (!seguro) {
      enviando.current = false;
      return;
    }
    preferenciaEmail.guardar("venta", enviarEmail);
    setLoading(true);
    try {
      const metodo_pago = pagoMixto
        ? pagos
            .map((p) =>
              esUSD(p)
                ? `usd: US$ ${p.monto}`
                : `${p.metodo}: ${formatCurrency(p.monto)}`,
            )
            .join(" + ")
        : pagos[0].metodo;
      const data = {
        ...form,
        cliente_id: form.cliente_id || null,
        clave_idempotencia: claveVenta.current,
        enviar_email: conEmail,
        email_destino: conEmail ? emailDestino.trim() : null,
        vendedor_id: vendedorId || null,
        total: totalACobrar,
        usar_saldo: saldoUsado,
        pagos: sinCobro ? [] : pagos.map((p) => ({
          metodo: p.metodo,
          monto: parseFloat(p.monto) || 0,
          tarjeta_id: p.tarjeta_id || null,
          cuotas: p.metodo === "credito" ? Number(p.cuotas) || 1 : null,
          aplicar_descuento: descuentoOpcional(p.metodo, cfgCobro.ajustes) && !!p.aplicar_descuento,
        })),
        metodo_pago,
        items: carrito.map((item) => ({
          producto_id: item.producto_id,
          variante_nombre: item.variante_nombre,
          nombre_producto: item.nombre_producto,
          cantidad: item.cantidad,
          precio_unitario: item.precio_unitario,
          subtotal: item.subtotal,
          ...(precioCambiado(item.precio_unitario, item.precio_lista)
            ? { precio_editado: item.precio_unitario }
            : {}),
          ...(item.pide_imei ? { imeis: item.imeis } : {}),
        })),
      };
      const result = await ventasService.create(data);
      toast.success(
        result.vuelto > 0
          ? `Venta ${result.numero_venta} registrada. Vuelto: ${formatCurrency(result.vuelto)}`
          : `Venta ${result.numero_venta} registrada`,
      );
      avisarEnvio(result.envio_email);
      onSave(result.id, clientes.find((c) => c.id === form.cliente_id), result.envio_email);
    } catch (error) {
      // Si cambiaron los precios o los descuentos, se vuelven a leer al reabrir la venta
      if (error?.response?.status === 409) invalidarConfigCobro();
      toast.error(
        mensajeError(error, "Error al registrar la venta"),
      );
    } finally {
      enviando.current = false;
      setLoading(false);
    }
  };

  const inputBase =
    "w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500";

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-6xl shadow-xl h-[90vh] flex flex-col overflow-hidden">
        {/* Encabezado fijo */}
        <div className="shrink-0 px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-800">
            Nueva Venta
            <span className="ml-2 text-sm font-normal text-gray-500">
              {nombreSucursal(sucursal)}
            </span>
          </h2>
          <button type="button" data-cerrar
            onClick={onClose}
            className="p-2 hover:bg-gray-100 rounded-lg transition"
          >
            <X size={20} className="text-gray-500" />
          </button>
        </div>

        {/* Contenido: en pantallas grandes cada columna tiene su propio scroll */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 overflow-y-auto lg:overflow-hidden">
          {/* Izquierda: buscador con combo + carrito */}
          <div className="flex flex-col min-h-0 p-6 gap-3 lg:border-r border-gray-100">
            <h3 className="font-medium text-gray-700 shrink-0">Agregar productos</h3>
            <div className="relative shrink-0 z-20">
              <Search
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
              />
              <input
                ref={buscadorRef}
                type="text"
                autoFocus
                role="combobox"
                aria-expanded={abierto && !!termino}
                aria-autocomplete="list"
                placeholder="Buscar por nombre, SKU o escanear código de barras..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setActivo(0);
                  setAbierto(true);
                }}
                onFocus={(e) => {
                  setAbierto(true);
                  e.target.select();
                }}
                onBlur={() => setAbierto(false)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setAbierto(true);
                    setActivo((a) => Math.min(a + 1, opcionesVisibles.length - 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActivo((a) => Math.max(a - 1, 0));
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    agregarPorCodigo(e);
                  } else if (e.key === "Escape" && (search || abierto)) {
                    e.preventDefault();
                    e.stopPropagation();
                    setSearch("");
                    setAbierto(false);
                  }
                }}
                className={`${inputBase} pl-9 pr-9`}
              />
              {search && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setSearch("");
                    buscadorRef.current?.focus();
                  }}
                  title="Limpiar búsqueda"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-500 hover:text-gray-700"
                >
                  <X size={16} />
                </button>
              )}

              {abierto && termino && (
                <div
                  ref={listaRef}
                  role="listbox"
                  className="absolute left-0 right-0 top-full mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-72 overflow-y-auto divide-y divide-gray-100"
                >
                  {opcionesVisibles.length === 0 ? (
                    <p className="text-sm text-gray-500 text-center py-4">
                      No se encontraron productos
                    </p>
                  ) : (
                    opcionesVisibles.map((o, i) => (
                      <OpcionBusqueda
                        key={o.key}
                        opcion={o}
                        activa={i === activo}
                        enCarrito={cantidadEnCarrito(o.producto, o.variante)}
                        onHover={() => setActivo(i)}
                        onElegir={() => elegirOpcion(o)}
                      />
                    ))
                  )}
                  {opciones.length > LIMITE_LISTA && (
                    <p className="text-xs text-gray-500 text-center py-2">
                      Mostrando {LIMITE_LISTA} de {opciones.length}. Escribí más
                      para afinar la búsqueda.
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3 lg:flex-1 lg:min-h-0 lg:overflow-y-auto pr-1">
            <h3 className="font-medium text-gray-700 shrink-0">
              Carrito
              {carrito.length > 0 && (
                <span className="ml-2 text-xs text-gray-500 font-normal">
                  {carrito.length} {carrito.length === 1 ? "artículo" : "artículos"}
                </span>
              )}
            </h3>
            {carrito.length === 0 ? (
              <div className="flex items-center gap-3 px-4 py-3 border-2 border-dashed border-gray-200 rounded-xl">
                <ShoppingCart size={20} className="text-gray-300 shrink-0" />
                <p className="text-sm text-gray-500">
                  El carrito está vacío. Buscá o escaneá un producto arriba.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {carrito.map((item) => (
                  <div
                    key={item.key}
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 bg-gray-50 rounded-xl"
                  >
                    <div className="basis-full sm:basis-0 sm:flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-800 line-clamp-2 break-words" title={item.nombre_producto}>
                        {item.nombre_base}
                      </p>
                      {item.variante_nombre && (
                        <p className="text-xs text-gray-600 break-words">{item.variante_nombre}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 mt-1 text-xs text-gray-500">
                        <PrecioEditable
                          value={item.precio_unitario}
                          lista={item.precio_lista}
                          onChange={(v) => cambiarPrecio(item.key, v)}
                          etiqueta={item.nombre_producto}
                        />
                        <span>c/u · stock {item.stock_disponible}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          actualizarCantidad(item.key, item.cantidad - 1)
                        }
                        className="w-7 h-7 bg-gray-200 rounded-lg hover:bg-gray-300 transition flex items-center justify-center"
                      >
                        <Minus size={12} />
                      </button>
                      <InputNumero
                        value={item.cantidad}
                        onChange={(v) => fijarCantidad(item.key, v)}
                        decimales={0}
                        max={item.stock_disponible}
                        className="w-12 h-7 text-center text-sm font-medium border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        disabled={item.cantidad >= item.stock_disponible}
                        title={
                          item.cantidad >= item.stock_disponible
                            ? "No hay más stock disponible"
                            : "Agregar una unidad"
                        }
                        onClick={() =>
                          actualizarCantidad(item.key, item.cantidad + 1)
                        }
                        className="w-7 h-7 bg-gray-200 rounded-lg hover:bg-gray-300 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center"
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                    <span className="text-sm font-semibold text-gray-700 sm:w-24 text-right ml-auto sm:ml-0">
                      {formatCurrency(item.subtotal)}
                    </span>
                    <button
                      type="button"
                      onClick={() => quitarDelCarrito(item.key)}
                      title="Quitar del carrito"
                      className="p-1 text-gray-500 hover:text-red-600"
                    >
                      <Trash2 size={16} />
                    </button>
                    {item.pide_imei && (
                      <div className="basis-full space-y-1">
                        {item.imeis.map((imei, n) => {
                          const error =
                            imei.length === 15 && !imeiValido(imei)
                              ? "IMEI inválido: revisá los números"
                              : imeiRepetido(imei)
                                ? "Este IMEI ya está cargado"
                                : null;
                          return (
                            <div key={n}>
                              <label className="flex items-center gap-2">
                                <span className="text-xs font-medium text-gray-600 shrink-0 w-20">
                                  IMEI{item.cantidad > 1 ? ` ${n + 1}` : ""}
                                </span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  autoComplete="off"
                                  value={imei}
                                  placeholder="15 números (escanealo de la caja)"
                                  onChange={(e) => cambiarImei(item.key, n, e.target.value)}
                                  // El lector termina con Enter: no debe confirmar la venta
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") e.preventDefault();
                                  }}
                                  aria-invalid={!!error}
                                  className={`flex-1 min-w-0 px-2 py-1 text-sm font-mono border rounded-lg focus:outline-none focus:ring-2 ${
                                    error
                                      ? "border-red-400 focus:ring-red-400"
                                      : imeiValido(imei)
                                        ? "border-green-500 focus:ring-green-500"
                                        : "border-gray-300 focus:ring-blue-500"
                                  }`}
                                />
                              </label>
                              {error && (
                                <p className="text-xs text-red-600 ml-22 pl-0.5">{error}</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            </div>
          </div>

          {/* Derecha: cliente, ajuste, cobro */}
          <div className="min-h-0 p-6 space-y-4 lg:overflow-y-auto">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_14rem] gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-sm font-medium text-gray-700">Cliente</label>
                  <button
                    type="button"
                    onClick={() => setNuevoCliente("")}
                    className="text-xs text-blue-600 hover:text-blue-700 font-medium"
                  >
                    + Nuevo cliente
                  </button>
                </div>
                <SelectorCliente
                  clientes={clientes}
                  value={form.cliente_id}
                  onChange={async (id) => {
                    setForm({ ...form, cliente_id: id });
                    const elegido = clientes.find((c) => c.id === id);
                    setEmailDestino(elegido?.email || "");
                    setUsarSaldo(false);
                    if (elegido?.saldo_a_favor > 0) {
                      setUsarSaldo(
                        await confirmar({
                          titulo: "Saldo a favor",
                          mensaje: `${elegido.nombre} tiene ${formatCurrency(elegido.saldo_a_favor)} de saldo a favor. ¿Usar saldo a favor en esta venta?`,
                          detalle: "Se resta del total. Si la venta es menor, lo que sobra le sigue quedando a favor.",
                          textoConfirmar: "Sí, usar el saldo",
                          textoCancelar: "No",
                        }),
                      );
                    }
                  }}
                  onNuevo={(texto) => setNuevoCliente(texto)}
                />
                {nuevoCliente != null && (
                  <NuevoClienteModal
                    inicial={nuevoCliente}
                    onClose={() => setNuevoCliente(null)}
                    onSave={(cliente) => {
                      setClientes((prev) => [...prev, cliente]);
                      setForm((f) => ({ ...f, cliente_id: cliente.id }));
                      setEmailDestino(cliente.email || "");
                      setNuevoCliente(null);
                    }}
                  />
                )}
              </div>
              <div>
                <label htmlFor="venta-vendedor" className="block text-sm font-medium text-gray-700 mb-1">
                  Vendió *
                </label>
                <select
                  id="venta-vendedor"
                  required
                  value={vendedorId}
                  onChange={(e) => setVendedorId(e.target.value)}
                  className={inputBase}
                >
                  <option value="">Elegí quién vendió</option>
                  {vendedores.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {emailConfigurado && (
              <CampoEnviarEmail
                activo={enviarEmail}
                onActivo={setEnviarEmail}
                email={emailDestino}
                onEmail={setEmailDestino}
                emailCliente={clientes.find((c) => c.id === form.cliente_id)?.email}
                hayCliente={!!form.cliente_id}
                que="el ticket"
              />
            )}

            {saldoCliente > 0 && (
              <label className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-green-200 bg-green-50 cursor-pointer">
                <span className="flex items-center gap-2 text-sm text-green-800">
                  <input
                    type="checkbox"
                    checked={usarSaldo}
                    onChange={(e) => setUsarSaldo(e.target.checked)}
                    className="w-4 h-4 text-green-600"
                  />
                  Usar saldo a favor
                </span>
                <span className="text-sm font-medium text-green-800">
                  {formatCurrency(saldoCliente)} disponible
                </span>
              </label>
            )}

            {/* Pago */}
            {sinCobro ? (
              <p className="text-sm text-green-800 bg-green-50 rounded-xl px-4 py-3">
                El saldo a favor cubre toda la venta: no hay nada que cobrar.
                {saldoCliente > saldoUsado && ` Le quedan ${formatCurrency(saldoCliente - saldoUsado)} a favor.`}
              </p>
            ) : (
            <div className="bg-gray-50 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-gray-700">
                  Medio de pago
                </p>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pagoMixto}
                    onChange={(e) => togglePagoMixto(e.target.checked)}
                    className="w-4 h-4 text-blue-600"
                  />
                  <span className="text-xs text-gray-600">Pago mixto</span>
                </label>
              </div>
              {pagos.map((pago, index) => (
                <div
                  key={index}
                  className={`grid grid-cols-2 gap-2 ${pagoMixto ? "relative bg-white border border-gray-200 rounded-xl p-2 pr-8" : ""}`}
                >
                  {pagoMixto && pagos.length > 2 && (
                    <button
                      type="button"
                      onClick={() => quitarPago(index)}
                      aria-label="Quitar este medio de pago"
                      title="Quitar este medio de pago"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-red-600"
                    >
                      <X size={14} />
                    </button>
                  )}
                  <select
                    value={pago.metodo}
                    onChange={(e) =>
                      handlePagoChange(index, "metodo", e.target.value)
                    }
                    className={inputBase}
                  >
                    {METODOS_PAGO.filter(
                      (m) => m.value !== "usd" || cotizacion.disponible,
                    ).map((m) => (
                      <option
                        key={m.value}
                        value={m.value}
                        disabled={usadoEnOtro(m.value, index)}
                      >
                        {m.label}
                        {usadoEnOtro(m.value, index) ? " (ya cargado)" : ""}
                      </option>
                    ))}
                  </select>
                  {(pagoMixto ||
                    pago.metodo === "efectivo" ||
                    pago.metodo === "usd") && (
                    <div className="relative">
                      <InputNumero
                        value={pago.monto}
                        onChange={(v) => handlePagoChange(index, "monto", v)}
                        placeholder={
                          pagoMixto
                            ? esUSD(pago)
                              ? "US$"
                              : "Monto"
                            : "Recibido"
                        }
                        className={inputBase}
                      />
                      <span className="absolute -top-2 left-3 px-1 bg-gray-50 text-[10px] text-gray-500">
                        {esUSD(pago)
                          ? "Recibido en US$"
                          : pagoMixto
                            ? "Monto en $"
                            : "Recibido"}
                      </span>
                    </div>
                  )}
                  <CamposTarjeta
                    pago={pago}
                    tarjetas={tarjetas}
                    cobrado={pagoMixto ? pesosDe(pago) : aCobrar}
                    onChange={(datos) => cambiarTarjeta(index, datos)}
                    className="col-span-2"
                  />
                  <CasillaDescuento
                    pago={pago}
                    ajustes={cfgCobro.ajustes}
                    onChange={(v) => cambiarTarjeta(index, { aplicar_descuento: v })}
                    className="col-span-2"
                  />
                  {pagoMixto && mixto && (
                    <p className="col-span-2 text-xs text-gray-500">
                      Cubre {formatCurrency(mixto.filas[index].base)} del precio de lista
                      {mixto.filas[index].pct ? (
                        <span className={mixto.filas[index].pct < 0 ? "text-green-700" : "text-orange-600"}>
                          {" "}
                          · {pago.metodo === "credito" ? "recargo" : mixto.filas[index].pct < 0 ? "descuento" : "recargo"}{" "}
                          {pago.metodo === "credito"
                            ? textoPct(mixto.filas[index].pct)
                            : textoPct(cfgCobro.ajustes[pago.metodo])}
                          {pago.metodo !== "credito" && mixto.filas[index].pct < 0 && fraccion < 1 && " (no aplica a todo)"}
                        </span>
                      ) : (
                        " · sin descuento"
                      )}
                    </p>
                  )}
                  {esUSD(pago) && (
                    <p className="col-span-2 text-xs text-gray-500">
                      Equivale a{" "}
                      <span className="font-medium text-gray-700">
                        {formatCurrency(pesosDe(pago))}
                      </span>{" "}
                      (dólar {formatCurrency(cotizacion.venta || 0)})
                    </p>
                  )}
                </div>
              ))}
              {pagoMixto && pagos.length < 5 && (
                <button
                  type="button"
                  onClick={agregarPago}
                  className="inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-700"
                >
                  <PlusCircle size={15} /> Agregar otro medio de pago
                </button>
              )}
              {vuelto !== null && hayUSD && (
                <p className="text-xs text-green-700 bg-green-50 rounded-lg px-3 py-2">
                  El vuelto de {formatCurrency(vuelto)} se entrega en pesos.
                </p>
              )}
              {mixtoExcede && (
                <p className="text-xs text-yellow-700 bg-yellow-50 rounded-lg px-3 py-2">
                  {hayUSD
                    ? "El vuelto solo puede salir de lo cobrado en efectivo o en dólares."
                    : "Los montos superan el total a cobrar."}
                </p>
              )}
              {sinCotizacion && (
                <p className="text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2">
                  No hay cotización del dólar disponible: no se puede cobrar en dólares.
                </p>
              )}
            </div>
            )}

            <div>
              <label className="block text-sm font-medium text-gray-500 mb-1">
                Notas (opcional)
              </label>
              <input
                type="text"
                value={form.notas}
                onChange={(e) => setForm({ ...form, notas: e.target.value })}
                className={inputBase}
              />
            </div>
          </div>
        </div>

        {/* Pie fijo: totales y confirmación */}
        <div className="shrink-0 border-t border-gray-200 bg-gray-50 px-6 py-4 flex flex-col md:flex-row md:items-center gap-4">
          <div className={`flex-1 grid grid-cols-2 ${saldoUsado > 0 ? "sm:grid-cols-5" : "sm:grid-cols-4"} gap-x-6 gap-y-1 text-sm`}>
            <div>
              <p className="text-xs text-gray-500">Precio de lista</p>
              <p className="font-medium text-gray-700">
                {formatCurrency(subtotal)}
              </p>
            </div>
            {saldoUsado > 0 && (
              <div>
                <p className="text-xs text-gray-500">Saldo a favor</p>
                <p className="font-medium text-green-700">- {formatCurrency(saldoUsado)}</p>
              </div>
            )}
            <div>
              <p className="text-xs text-gray-500">{textoAjuste}</p>
              <p
                className={`font-medium ${
                  ajusteMedio < 0 ? "text-green-700" : ajusteMedio > 0 ? "text-orange-500" : "text-gray-500"
                }`}
              >
                {ajusteMedio ? `${ajusteMedio < 0 ? "- " : "+ "}${formatCurrency(Math.abs(ajusteMedio))}` : "-"}
              </p>
            </div>
            <div>
              <p className="text-xs text-gray-500">{saldoUsado > 0 ? "A cobrar" : "Total a cobrar"}</p>
              <p className="text-xl font-bold text-gray-800">
                {formatCurrency(aCobrar)}
              </p>
              <PrecioUSD pesos={aCobrar} />
            </div>
            <div>
              {vuelto !== null && (
                <>
                  <p className="text-xs text-gray-500">Vuelto (en pesos)</p>
                  <p className="font-bold text-green-700">
                    {formatCurrency(vuelto)}
                  </p>
                </>
              )}
              {faltaCobrar !== null && (
                <>
                  <p className="text-xs text-red-500">{pagoMixto ? "Falta cubrir (precio de lista)" : "Falta cobrar"}</p>
                  <p className="font-bold text-red-600">
                    {formatCurrency(faltaCobrar)}
                  </p>
                </>
              )}
              {mixtoExcede && (
                <>
                  <p className="text-xs text-yellow-600">Excede el total</p>
                  <p className="font-bold text-yellow-600">Revisá los montos</p>
                </>
              )}
            </div>
          </div>
          <button type="button"
            onClick={handleSubmit}
            disabled={!puedeConfirmar || loading}
            className="md:w-72 py-3 bg-blue-600 text-white rounded-xl font-semibold hover:bg-blue-700 disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed transition"
          >
            {loading
              ? "Registrando..."
              : `Confirmar venta — ${formatCurrency(aCobrar)}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function BadgePago({ metodoPago }) {
  const { esMixto, partes } = parsearMetodoPago(metodoPago);
  if (esMixto) {
    return (
      <span
        title={partes.map((p) => `${p.metodo}: ${p.monto}`).join(" + ")}
        className="px-2 py-1 bg-purple-50 text-purple-700 rounded-lg text-xs font-medium cursor-help"
      >
        Mixto
      </span>
    );
  }
  return (
    <span className="px-2 py-1 bg-blue-50 text-blue-700 rounded-lg text-xs font-medium">
      {partes[0]?.metodo || "-"}
    </span>
  );
}

// Acciones del menú de tres puntitos de cada venta
function construirAcciones({
  venta,
  puedeCancelar,
  onCancel,
  onImprimir,
  onVerDetalle,
  onEnviarEmail,
  onWhatsApp,
  onDevolver,
  onCambiar,
}) {
  return [
    {
      label: "Ver detalle",
      icono: <Eye size={15} />,
      onClick: () => onVerDetalle(venta),
    },
    {
      label: "Abrir en pestaña nueva",
      icono: <ExternalLink size={15} />,
      onClick: () => window.open(`/ventas/${venta._id}`, "_blank", "noopener"),
    },
    {
      label: "Imprimir ticket",
      icono: <Printer size={15} />,
      onClick: () => onImprimir(venta),
    },
    onEnviarEmail && {
      label: "Enviar ticket por email",
      icono: <Mail size={15} />,
      onClick: () => onEnviarEmail(venta),
    },
    onWhatsApp && {
      label: "Enviar ticket por WhatsApp",
      icono: <MessageCircle size={15} />,
      onClick: () => onWhatsApp(venta),
    },
    onCambiar && {
      label: "Cambiar productos",
      icono: <Repeat size={15} />,
      onClick: () => onCambiar(venta),
    },
    onDevolver && {
      label: "Registrar devolución",
      icono: <Undo2 size={15} />,
      onClick: () => onDevolver(venta),
    },
    venta.estado === "completada" &&
      puedeCancelar && {
        label: "Cancelar venta",
        icono: <Ban size={15} />,
        peligro: true,
        onClick: () => onCancel(venta._id, venta.numero_venta),
      },
  ];
}

function FilaVenta({
  venta,
  clientes,
  puedeCancelar,
  onCancel,
  onImprimir,
  onEnviarEmail,
  onWhatsApp,
  onDevolver,
  onCambiar,
  onVerDetalle,
}) {
  const [expandido, setExpandido] = useState(false);
  const cliente = clientes.find((c) => c.id === venta.cliente_id);
  const pago = parsearMetodoPago(venta.metodo_pago);

  return (
    <>
      {/* Desktop */}
      <tr className="hidden md:table-row hover:bg-gray-50 transition-[background-color]">
        <td className="col-centro px-6 py-4 ">
          <button type="button"
            onClick={() => onVerDetalle(venta)}
            className="font-medium text-blue-600 hover:text-blue-800 hover:underline whitespace-nowrap"
          >
            {venta.numero_venta}
          </button>
        </td>
        <td className="col-centro px-6 py-4 text-sm  text-gray-700">
          {venta.fecha ? formatDateTime(venta.fecha) : "-"}
        </td>
        <td className="px-6 py-4 text-sm  text-gray-600">
          {cliente
            ? `${cliente.nombre} ${cliente.apellido || ""}`
            : "Consumidor final"}
        </td>
        <td className="hidden xl:table-cell px-6 py-4 text-sm  text-gray-600">
          {nombreSucursal(venta.sucursal)}
          {venta.vendedor_nombre && (
            <span className="block text-xs text-gray-500">Vendió: {venta.vendedor_nombre}</span>
          )}
        </td>
        <td className="hidden xl:table-cell col-num px-6 py-4 text-sm text-gray-600">
          {venta.items?.length || 0}
        </td>
        <td className="col-centro px-6 py-4 ">
          <BadgePago metodoPago={venta.metodo_pago} />
        </td>
        <td className="col-num px-6 py-4 text-sm font-semibold text-gray-800">
          {formatCurrency(venta.total)}
        </td>
        <td className="col-centro px-6 py-4 ">
          <span className={`px-2 py-1 rounded-lg text-xs font-medium ${estadoVenta(venta).color}`}>
            {estadoVenta(venta).texto}
          </span>
        </td>
        <td className="col-acc px-6 py-4 ">
          <div className="flex items-center justify-center gap-2">
            <button type="button"
              onClick={() => setExpandido(!expandido)}
              className="p-1 text-gray-500 hover:text-gray-600"
            >
              {expandido ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            <MenuAcciones
              acciones={construirAcciones({
                venta,
                puedeCancelar,
                onCancel,
                onImprimir,
                onVerDetalle,
                onEnviarEmail,
                onWhatsApp,
                onDevolver,
                onCambiar,
              })}
            />
          </div>
        </td>
      </tr>

      {/* Desktop expandido */}
      {expandido && (
        <tr className="hidden md:table-row">
          <td colSpan={9} className="px-6 pb-4 bg-gray-50">
            <div className="rounded-xl border border-gray-200 overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-gray-100">
                  <tr>
                    <th className="text-center px-4 py-2 text-xs font-medium text-gray-500">
                      Producto
                    </th>
                    <th className="text-center px-4 py-2 text-xs font-medium text-gray-500">
                      Cantidad
                    </th>
                    <th className="text-center px-4 py-2 text-xs font-medium text-gray-500">
                      Precio unit.
                    </th>
                    <th className="text-center px-4 py-2 text-xs font-medium text-gray-500">
                      Subtotal
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {venta.items?.map((item, i) => (
                    <tr key={i} className="bg-white">
                      <td className="px-4 py-2  font-medium text-gray-700">
                        {item.nombre_producto}
                        {item.imeis?.length > 0 && (
                          <p className="text-xs font-normal font-mono text-gray-500">
                            IMEI: {item.imeis.join(", ")}
                          </p>
                        )}
                      </td>
                      <td className="col-num px-4 py-2 text-gray-600">
                        {item.cantidad}
                      </td>
                      <td className="col-num px-4 py-2 text-gray-600">
                        {formatCurrency(item.precio_unitario)}
                      </td>
                      <td className="col-num px-4 py-2 font-medium text-gray-700">
                        {formatCurrency(item.subtotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="px-4 py-2 bg-gray-50 flex flex-wrap justify-between gap-2 text-sm">
                <span className="text-gray-500">
                  Pago:{" "}
                  <span className="font-medium text-gray-700">
                    {pago.esMixto
                      ? `Mixto (${pago.partes
                          .map((p) => `${p.metodo} ${p.monto}`)
                          .join(" + ")})`
                      : pago.partes[0]?.metodo || "-"}
                  </span>
                  {desgloseCambio(venta) && (
                    <span className="block text-xs text-gray-500 mt-0.5">{desgloseCambio(venta)}</span>
                  )}
                </span>
                {venta.descuento > 0 && (
                  <span className="text-gray-500">
                    Descuento:{" "}
                    <span className="font-medium text-red-600">
                      - {formatCurrency(venta.descuento)}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

// Card mobile separada
function CardVentaMobile({
  venta,
  clientes,
  puedeCancelar,
  onCancel,
  onImprimir,
  onEnviarEmail,
  onWhatsApp,
  onDevolver,
  onCambiar,
  onVerDetalle,
}) {
  const [expandido, setExpandido] = useState(false);
  const cliente = clientes.find((c) => c.id === venta.cliente_id);
  const pago = parsearMetodoPago(venta.metodo_pago);

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
      <div className="p-4">
        <div className="flex items-center justify-between mb-2">
          <button type="button"
            onClick={() => onVerDetalle(venta)}
            className="font-medium text-blue-600 hover:text-blue-800 hover:underline"
          >
            {venta.numero_venta}
          </button>
          <span className={`px-2 py-1 rounded-lg text-xs font-medium ${estadoVenta(venta).color}`}>
            {estadoVenta(venta).texto}
          </span>
        </div>
        <div className="space-y-1 text-sm text-gray-600">
          <p>
            {cliente
              ? `${cliente.nombre} ${cliente.apellido || ""}`
              : "Consumidor final"}
          </p>
          <p>{venta.fecha ? formatDateTime(venta.fecha) : "-"}</p>
          <div className="flex items-center gap-2 flex-wrap">
            <BadgePago metodoPago={venta.metodo_pago} />
            <span className="text-xs text-gray-500">
              {nombreSucursal(venta.sucursal)}
              {venta.vendedor_nombre && ` · ${venta.vendedor_nombre}`}
            </span>
          </div>
        </div>
        <div className="flex items-center justify-between mt-3">
          <span className="font-bold text-gray-800">
            {formatCurrency(venta.total)}
          </span>
          <div className="flex items-center gap-2">
            <button type="button"
              onClick={() => setExpandido(!expandido)}
              className="p-1 text-gray-500 hover:text-gray-600"
            >
              {expandido ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            <MenuAcciones
              acciones={construirAcciones({
                venta,
                puedeCancelar,
                onCancel,
                onImprimir,
                onVerDetalle,
                onEnviarEmail,
                onWhatsApp,
                onDevolver,
                onCambiar,
              })}
            />
          </div>
        </div>
      </div>

      {expandido && (
        <div className="border-t border-gray-100 p-4 bg-gray-50 space-y-2">
          {venta.items?.map((item, i) => (
            <div key={i} className="flex justify-between text-xs text-gray-600">
              <span>
                {item.nombre_producto} x{item.cantidad}
                {item.imeis?.length > 0 && (
                  <span className="block font-mono text-gray-500">
                    IMEI: {item.imeis.join(", ")}
                  </span>
                )}
              </span>
              <span className="font-medium">
                {formatCurrency(item.subtotal)}
              </span>
            </div>
          ))}
          {venta.descuento > 0 && (
            <div className="flex justify-between text-xs text-red-600 border-t border-gray-200 pt-1">
              <span>Descuento por medio de pago</span>
              <span>- {formatCurrency(venta.descuento)}</span>
            </div>
          )}
          {pago.esMixto && (
            <div className="border-t border-gray-200 pt-1 space-y-0.5">
              {pago.partes.map((p, i) => (
                <div
                  key={i}
                  className="flex justify-between text-xs text-gray-600"
                >
                  <span>{p.metodo}</span>
                  <span className="font-medium">{p.monto}</span>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-between text-sm font-bold text-gray-800 border-t border-gray-200 pt-1">
            <span>Total</span>
            <span>{formatCurrency(venta.total)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function ModalDetalleVenta({ venta, cliente, onClose, onImprimir }) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-3xl shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-gray-100 sticky top-0 bg-white flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-800">
            Venta {venta.numero_venta}
          </h2>
          <div className="flex items-center gap-2">
            <button type="button" data-cerrar
              onClick={onClose}
              className="p-2 hover:bg-gray-100 rounded-lg transition"
            >
              <X size={20} className="text-gray-500" />
            </button>
          </div>
        </div>
        <div className="p-6">
          <DetalleVenta venta={venta} cliente={cliente} />
          <div className="mt-4">
            <ListaDevoluciones venta={venta} onImprimir={(d) => imprimirDevolucion(venta, d, cliente)} />
          </div>
        </div>
        <div className="p-6 border-t border-gray-100 flex justify-end gap-3">
          <button type="button" data-cerrar
            onClick={onClose}
            className="px-4 py-2 border border-gray-300 text-gray-700 rounded-xl text-sm hover:bg-gray-50 transition"
          >
            Cerrar
          </button>
          <button type="button"
            onClick={() => onImprimir(venta)}
            className="flex items-center gap-2 px-4 py-2 bg-gray-800 text-white rounded-xl text-sm hover:bg-gray-900 transition"
          >
            <Printer size={16} />
            Imprimir ticket
          </button>
        </div>
      </div>
    </div>
  );
}

// Una opción de la ventana "Venta registrada"; queda tildada al usarla
function OpcionTicket({ hecho, icono, texto, onClick, color }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border text-sm font-medium transition ${
        hecho ? "border-gray-200 bg-gray-50 text-gray-500" : "border-gray-200 hover:bg-gray-50 text-gray-800"
      }`}
    >
      <span className={hecho ? "text-green-600" : color}>{hecho ? <CheckCircle size={18} /> : icono}</span>
      {texto}
      {hecho && <span className="ml-auto text-xs font-normal">Listo</span>}
    </button>
  );
}

// Después de registrar una venta: imprimir el ticket, mandarlo por WhatsApp o
// por email (se puede hacer más de una cosa; también desde el listado)
function VentaRegistrada({ venta, envioEmail, emailConfigurado, onImprimir, onWhatsApp, onEmail, onClose }) {
  const [hecho, setHecho] = useState({});
  const marcar = (que, accion) => () => {
    setHecho((h) => ({ ...h, [que]: true }));
    accion();
  };
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-40 p-4">
      <div className="bg-white rounded-2xl w-full max-w-sm shadow-xl p-6 space-y-4" role="dialog" aria-labelledby="venta-registrada">
        <div className="text-center space-y-1">
          <CheckCircle size={40} className="mx-auto text-green-600" />
          <h2 id="venta-registrada" className="text-lg font-semibold text-gray-800">
            Venta {venta.numero_venta} registrada
          </h2>
          <p className="text-sm text-gray-500">
            Total {formatCurrency(venta.total)} · ¿Qué querés hacer con el ticket?
          </p>
        </div>
        <div className="space-y-2">
          <OpcionTicket hecho={hecho.imprimir} icono={<Printer size={18} />} color="text-blue-600" texto="Imprimir ticket" onClick={marcar("imprimir", onImprimir)} />
          <OpcionTicket
            hecho={hecho.whatsapp}
            icono={<MessageCircle size={18} />}
            color="text-green-600"
            texto="Enviar por WhatsApp"
            onClick={marcar("whatsapp", onWhatsApp)}
          />
          {envioEmail?.enviado ? (
            <p className="flex items-center gap-2 text-xs text-gray-500 px-1">
              <CheckCircle size={14} className="text-green-600" /> Ya se envió por email a {envioEmail.destino}
            </p>
          ) : (
            emailConfigurado && (
              <OpcionTicket hecho={hecho.email} icono={<Mail size={18} />} color="text-gray-600" texto="Enviar por email" onClick={marcar("email", onEmail)} />
            )
          )}
        </div>
        <button data-cerrar
          type="button"
          onClick={onClose}
          className="w-full py-2 bg-blue-600 text-white rounded-xl text-sm font-medium hover:bg-blue-700"
        >
          Listo
        </button>
      </div>
    </div>
  );
}

const LIMITE_VENTAS = 1000;
// Qué se le pide al servidor según los filtros (lo demás se filtra en pantalla)
const consultaVentas = (f) => {
  const q = f.busqueda?.trim();
  const invertido = f.fecha_desde && f.fecha_hasta && f.fecha_hasta < f.fecha_desde;
  return {
    desde: invertido ? "" : f.fecha_desde,
    hasta: invertido ? "" : f.fecha_hasta,
    q: q && q.length >= 3 ? q : "",
  };
};

export default function Ventas() {
  const { user } = useAuth();
  const { opciones: sucursalesOpc } = useSucursales();
  // El vendedor vende en la caja abierta de su sucursal (el cajero, en la suya)
  const esVendedor = user?.rol === "vendedor";
  // El admin vende en su caja; si no abrió ninguna, en la caja abierta de la
  // sucursal que elija (como un vendedor de las dos sucursales)
  const esAdmin = user?.rol === "administrador";
  const [adminSinCaja, setAdminSinCaja] = useState(false);
  const [cajasAbiertas, setCajasAbiertas] = useState([]);
  // Devolución en curso y la recién registrada (para imprimir / WhatsApp)
  const [ventaDevolver, setVentaDevolver] = useState(null);
  const [ventaCambio, setVentaCambio] = useState(null);
  const [devolucionHecha, setDevolucionHecha] = useState(null);
  const [whatsAppDevolucion, setWhatsAppDevolucion] = useState(null);
  const eligeSucursal = (esVendedor && user?.sucursales?.length > 1) || (esAdmin && adminSinCaja);
  const [sucursalVendedor, setSucursalVendedor] = useState(
    user?.sucursales?.length === 1 ? user.sucursales[0] : "",
  );
  const [motivoCaja, setMotivoCaja] = useState("");
  const [ventas, setVentas] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [productos, setProductos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showFiltros, setShowFiltros] = useState(false);
  // null = todavía se está consultando la caja (no se muestra como cerrada)
  const [cajaAbierta, setCajaAbierta] = useState(null);
  const [cajaActual, setCajaActual] = useState(null);
  const [showTicket, setShowTicket] = useState(false);
  const [ventaImprimir, setVentaImprimir] = useState(null);
  const [ventaDetalle, setVentaDetalle] = useState(null);
  const emailConfigurado = useEmailConfigurado();
  // Venta cuyo ticket se envía (o reenvía) por email
  const [emailDe, setEmailDe] = useState(null);
  // Venta cuyo ticket se manda por WhatsApp
  const [whatsAppDe, setWhatsAppDe] = useState(null);
  // Venta recién registrada: se pregunta si imprimir o enviar el ticket
  const [ventaRegistrada, setVentaRegistrada] = useState(null);
  // "Nueva venta" desde Inicio llega con ?nueva=1: si la caja está abierta se
  // abre el formulario; si no, queda el aviso para abrirla
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const puedeAbrirCaja = ["cajero", "administrador"].includes(user?.rol);
  // Para el filtro "Vendedor": todo el personal que vende, aunque todavía no tenga ventas
  const personalVentas = usePersonal();

  const [filtros, setFiltros] = useState({
    busqueda: "",
    metodo_pago: "",
    fecha_desde: "",
    fecha_hasta: "",
    producto: "",
    cliente_id: "",
    vendedor: "",
    sucursal: "",
    estado: "",
  });

  // Caja en la que se va a registrar la venta
  const cargarCaja = async (sucursal = sucursalVendedor) => {
    try {
      let caja;
      if (esVendedor) {
        caja =
          sucursal || user?.sucursales?.length === 1
            ? await cajaService.getParaVender(sucursal || undefined)
            : { estado: "cerrada", motivo: "Elegí la sucursal en la que vas a vender." };
      } else {
        caja = await cajaService.getActual();
        if (esAdmin) {
          cajaService.getAbiertas().then(setCajasAbiertas).catch(() => {});
          setAdminSinCaja(caja?.estado !== "abierta");
          if (caja?.estado !== "abierta") caja = await cajaService.getParaVender(sucursal || undefined);
          // Con una sola caja abierta se usa esa: se muestra elegida
          if (caja?.estado === "abierta" && !sucursal) setSucursalVendedor(caja.sucursal);
        }
      }
      setCajaAbierta(caja?.estado === "abierta");
      setCajaActual(caja);
      setMotivoCaja(caja?.motivo || "");
      if (params.get("nueva") === "1") {
        if (caja?.estado === "abierta") setShowModal(true);
        setParams({}, { replace: true });
      }
    } catch {
      setCajaAbierta(false);
      setCajaActual(null);
    }
  };

  const fetchData = async () => {
    try {
      // La caja se consulta en paralelo y por separado: es una consulta
      // liviana y habilita el botón sin esperar el listado de ventas
      const caja = cargarCaja();
      const [vs, cs, ps] = await Promise.all([
        ventasService.getAll(consultaVentas(filtros)),
        clientesService.getAll(),
        productosService.getAll(),
      ]);
      setVentas(vs);
      setClientes(cs);
      setProductos(ps);
      await caja;
    } catch (error) {
      toast.error("Error al cargar ventas");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Las fechas y la búsqueda se consultan al servidor (así se encuentran
  // también las ventas más viejas que las últimas 1000)
  const claveConsulta = JSON.stringify(consultaVentas(filtros));
  const primeraConsulta = useRef(true);
  useEffect(() => {
    if (primeraConsulta.current) {
      primeraConsulta.current = false;
      return;
    }
    const t = setTimeout(() => {
      ventasService
        .getAll(JSON.parse(claveConsulta))
        .then(setVentas)
        .catch((e) => toast.error(mensajeError(e, "Error al buscar ventas")));
    }, 400);
    return () => clearTimeout(t);
  }, [claveConsulta]);

  const handleCancel = async (id, numero) => {
    if (
      !(await confirmar({
        mensaje: `¿Estás seguro de que querés cancelar la venta ${numero}?`,
        detalle: "Se restaura el stock y se registra la devolución del dinero en la caja abierta.",
        textoConfirmar: "Sí, cancelar la venta",
        peligro: true,
      }))
    )
      return;
    try {
      await ventasService.cancel(id);
      toast.success("Venta cancelada: stock restaurado y dinero devuelto desde la caja");
      fetchData();
    } catch (error) {
      toast.error(mensajeError(error, "Error al cancelar la venta"));
    }
  };

  // Solo se pueden cancelar ventas de la caja abierta (las de cajas ya
  // cerradas quedaron incluidas en un cierre)
  // Coincide con el servidor: cancela el cajero que abrió la caja de la
  // sucursal de la venta, o un administrador (en cualquier caja abierta). El
  // vendedor no cancela.
  // Caja donde este usuario puede devolver dinero de una venta de esa sucursal
  // (la misma regla que cancelar, pero para ventas de cualquier fecha)
  const cajaParaDevolver = (v) =>
    user?.rol === "administrador"
      ? cajasAbiertas.find((c) => c.sucursal === v.sucursal)
      : user?.rol === "cajero" && cajaActual?.estado === "abierta" && cajaActual.sucursal === v.sucursal
        ? cajaActual
        : null;
  const puedeDevolver = (v) => v.estado === "completada" && quedaParaDevolver(v) && !!cajaParaDevolver(v);

  const puedeCancelar = (v) => {
    if (v.estado !== "completada" || v.devoluciones?.length) return false;
    const caja =
      user?.rol === "administrador"
        ? cajasAbiertas.find((c) => c.sucursal === v.sucursal)
        : user?.rol === "cajero" && cajaActual?.estado === "abierta" && cajaActual.sucursal === v.sucursal
          ? cajaActual
          : null;
    return !!caja && new Date(v.fecha) >= new Date(caja.fecha_apertura);
  };

  const limpiarFiltros = () =>
    setFiltros({
      busqueda: "",
      metodo_pago: "",
      fecha_desde: "",
      fecha_hasta: "",
      producto: "",
      cliente_id: "",
      vendedor: "",
      sucursal: "",
      estado: "",
    });

  const filtrosActivos = Object.values(filtros).some((v) => v !== "");

  const filtered = ventas.filter((venta) => {
    if (
      filtros.busqueda &&
      !venta.numero_venta
        ?.toLowerCase()
        .includes(filtros.busqueda.toLowerCase()) &&
      !venta.items?.some((i) =>
        i.imeis?.some((x) => normalizarImei(filtros.busqueda).length >= 4 && x.includes(normalizarImei(filtros.busqueda))),
      )
    )
      return false;
    if (
      filtros.metodo_pago &&
      !venta.metodo_pago?.includes(filtros.metodo_pago)
    )
      return false;
    if (filtros.vendedor && venta.vendedor_nombre !== filtros.vendedor) return false;
    if (filtros.cliente_id && venta.cliente_id !== filtros.cliente_id)
      return false;
    if (filtros.fecha_desde && new Date(venta.fecha) < fechaLocal(filtros.fecha_desde)) return false;
    if (filtros.fecha_hasta && new Date(venta.fecha) > fechaLocal(filtros.fecha_hasta, true)) return false;
    if (filtros.producto) {
      const tieneProducto = venta.items?.some((item) =>
        item.nombre_producto
          ?.toLowerCase()
          .includes(filtros.producto.toLowerCase()),
      );
      if (!tieneProducto) return false;
    }
    if (filtros.estado && venta.estado !== filtros.estado) return false;
    if (filtros.sucursal && venta.sucursal !== filtros.sucursal) return false;
    return true;
  });

  const totalFiltrado = filtered
    .filter((v) => v.estado === "completada")
    .reduce((acc, v) => acc + v.total - (v.total_devuelto || 0), 0);

  const nombreCliente = (v) => {
    const c = clientes.find((x) => x.id === v.cliente_id);
    return c ? `${c.nombre} ${c.apellido || ""}`.trim() : "Consumidor final";
  };

  const tabla = useTabla(filtered, {
    porPagina: 20,
    ordenInicial: { campo: "fecha", dir: "desc" },
    accessors: {
      fecha: (v) => (v.fecha ? new Date(v.fecha).getTime() : null),
      cliente: nombreCliente,
      productos: (v) => v.items?.length || 0,
      pago: (v) => v.metodo_pago,
    },
  });
  const ventasPaginadas = tabla.filas;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Ventas</h1>
          <p className="text-gray-500 text-sm mt-1">
            {ventas.length} ventas registradas
          </p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        {eligeSucursal && (
          <select
            value={sucursalVendedor}
            onChange={(e) => {
              setSucursalVendedor(e.target.value);
              cargarCaja(e.target.value);
            }}
            className="px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">Elegí la sucursal</option>
            {sucursalesOpc.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        )}
        <button type="button"
          disabled={cajaAbierta === null}
          onClick={() => {
            if (!cajaAbierta) {
              toast.error(
                motivoCaja || "Debe haber una caja abierta para registrar ventas",
              );
              return;
            }
            setShowModal(true);
          }}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl hover:opacity-90 transition text-sm font-medium text-white ${
            cajaAbierta !== false
              ? "bg-blue-600 hover:bg-blue-700 disabled:opacity-70 disabled:cursor-wait"
              : "bg-gray-400 cursor-not-allowed"
          }`}
        >
          <Plus size={18} />
          Nueva Venta
          {cajaAbierta === false && (
            <span className="text-xs opacity-75">(caja cerrada)</span>
          )}
        </button>
        </div>
      </div>

      {/* Caja cerrada: se avisa y se ofrece abrirla (o pedirla, si es vendedor) */}
      {cajaAbierta === false && (
        <div role="status" className="flex flex-col sm:flex-row sm:items-center gap-3 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3">
          <Lock size={20} className="text-amber-600 shrink-0" />
          <div className="flex-1 text-sm">
            <p className="font-semibold text-amber-900">Abrí la caja para vender</p>
            <p className="text-amber-800">
              {puedeAbrirCaja
                ? motivoCaja || "Para registrar ventas tiene que haber una caja abierta en la sucursal."
                : motivoCaja || "Pedile a un cajero que abra la caja de tu sucursal."}
            </p>
          </div>
          {puedeAbrirCaja && (
            <button
              type="button"
              onClick={() => navigate(`/caja?abrir=1&volver=${encodeURIComponent("/ventas?nueva=1")}`)}
              className="flex items-center justify-center gap-2 px-4 py-2 bg-green-600 text-white rounded-xl text-sm font-medium hover:bg-green-700 transition"
            >
              <Unlock size={16} /> Abrir caja
            </button>
          )}
        </div>
      )}

      {/* Buscador y filtros */}
      <div className="space-y-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search
              size={18}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
            />
            <input
              type="text"
              placeholder="Buscar por número de venta o IMEI..."
              value={filtros.busqueda}
              onChange={(e) =>
                setFiltros({ ...filtros, busqueda: e.target.value })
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

        {/* Panel de filtros */}
        {showFiltros && (
          <div className="bg-white border border-gray-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Método de pago
              </label>
              <select
                value={filtros.metodo_pago}
                onChange={(e) =>
                  setFiltros({ ...filtros, metodo_pago: e.target.value })
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Todos</option>
                {METODOS_PAGO.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Cliente
              </label>
              <select
                value={filtros.cliente_id}
                onChange={(e) =>
                  setFiltros({ ...filtros, cliente_id: e.target.value })
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Todos</option>
                {[...clientes].sort((a, b) => `${a.nombre} ${a.apellido || ""}`.localeCompare(`${b.nombre} ${b.apellido || ""}`, "es")).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} {c.apellido || ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Vendedor
              </label>
              <select
                value={filtros.vendedor}
                onChange={(e) => setFiltros({ ...filtros, vendedor: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Todos</option>
                {[
                  ...new Set([
                    ...personalVentas
                      .filter((p) => ["vendedor", "cajero", "administrador"].includes(p.rol))
                      .map((p) => p.nombre),
                    ...ventas.map((v) => v.vendedor_nombre),
                  ].filter(Boolean)),
                ]
                  .sort((a, b) => a.localeCompare(b, "es"))
                  .map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Producto
              </label>
              <input
                type="text"
                placeholder="Nombre del producto..."
                value={filtros.producto}
                onChange={(e) =>
                  setFiltros({ ...filtros, producto: e.target.value })
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Fecha desde
              </label>
              <input
                type="date"
                max={filtros.fecha_hasta || undefined}
                value={filtros.fecha_desde}
                onChange={(e) =>
                  setFiltros({ ...filtros, fecha_desde: e.target.value })
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Fecha hasta
              </label>
              <input
                type="date"
                min={filtros.fecha_desde || undefined}
                value={filtros.fecha_hasta}
                onChange={(e) =>
                  setFiltros({ ...filtros, fecha_hasta: e.target.value })
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <AvisoRango desde={filtros.fecha_desde} hasta={filtros.fecha_hasta} className="mt-1" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Sucursal
              </label>
              <select
                value={filtros.sucursal}
                onChange={(e) =>
                  setFiltros({ ...filtros, sucursal: e.target.value })
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Todas</option>
                {SUCURSALES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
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
                <option value="completada">Completadas</option>
                <option value="cancelada">Canceladas</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Sin filtros se traen las últimas 1000: se avisa cómo ver las anteriores */}
      {!loading && ventas.length >= LIMITE_VENTAS && !Object.values(JSON.parse(claveConsulta)).some(Boolean) && (
        <p className="text-sm text-gray-500">
          Se muestran las últimas {LIMITE_VENTAS} ventas. Para ver anteriores, buscá por número o IMEI, o elegí fechas en los filtros.
        </p>
      )}

      {/* Resumen filtrado */}
      {filtrosActivos && (
        <div className="bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 flex items-center justify-between">
          <span className="text-sm text-blue-700">
            {filtered.length === 1 ? "1 venta encontrada" : `${filtered.length} ventas encontradas`}
          </span>
          <span className="text-sm font-bold text-blue-800">
            Total: {formatCurrency(totalFiltrado)}
          </span>
        </div>
      )}

      {loading ? (
        <div className="text-center py-12 text-gray-500">Cargando...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12">
          <ShoppingCart size={48} className="mx-auto text-gray-300 mb-3" />
          <p className="text-gray-500">No se encontraron ventas</p>
        </div>
      ) : (
        <>
          {/* Desktop */}
          <div className="hidden md:block bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  <ThOrdenable campo="numero_venta" tabla={tabla} align="center">
                    Número
                  </ThOrdenable>
                  <ThOrdenable campo="fecha" tabla={tabla} align="center">
                    Fecha
                  </ThOrdenable>
                  <ThOrdenable campo="cliente" tabla={tabla} align="center">
                    Cliente
                  </ThOrdenable>
                  <ThOrdenable campo="sucursal" tabla={tabla} align="center" className="hidden xl:table-cell px-6 py-3">
                    Sucursal
                  </ThOrdenable>
                  <ThOrdenable campo="productos" tabla={tabla} align="center" className="hidden xl:table-cell px-6 py-3">
                    Productos
                  </ThOrdenable>
                  <ThOrdenable campo="pago" tabla={tabla} align="center">
                    Medio de pago
                  </ThOrdenable>
                  <ThOrdenable campo="total" tabla={tabla} align="center">
                    Total
                  </ThOrdenable>
                  <ThOrdenable campo="estado" tabla={tabla} align="center">
                    Estado
                  </ThOrdenable>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {ventasPaginadas.map((venta) => (
                  <FilaVenta
                    key={venta._id}
                    venta={venta}
                    clientes={clientes}
                    puedeCancelar={puedeCancelar(venta)}
                    onVerDetalle={setVentaDetalle}
                    onCancel={handleCancel}
                    onImprimir={(v) => {
                      setVentaImprimir(v);
                      setShowTicket(true);
                    }}
                    onEnviarEmail={emailConfigurado ? setEmailDe : undefined}
                    onWhatsApp={setWhatsAppDe}
                    onDevolver={puedeDevolver(venta) ? setVentaDevolver : null}
                    onCambiar={puedeDevolver(venta) ? setVentaCambio : null}
                  />
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile */}
          <div className="md:hidden space-y-3">
            {ventasPaginadas.map((venta) => (
              <CardVentaMobile
                key={venta._id}
                venta={venta}
                clientes={clientes}
                puedeCancelar={puedeCancelar(venta)}
                onVerDetalle={setVentaDetalle}
                onCancel={handleCancel}
                onImprimir={(v) => {
                  setVentaImprimir(v);
                  setShowTicket(true);
                }}
                onEnviarEmail={emailConfigurado ? setEmailDe : undefined}
                    onWhatsApp={setWhatsAppDe}
                onDevolver={puedeDevolver(venta) ? setVentaDevolver : null}
                onCambiar={puedeDevolver(venta) ? setVentaCambio : null}
              />
            ))}
          </div>

          <Paginacion nombre={["venta", "ventas"]}
            total={tabla.total}
            porPagina={tabla.porPagina}
            paginaActual={tabla.pagina}
            onChange={tabla.setPagina}
          />
        </>
      )}

      {showModal && (
        <NuevaVentaModal
          sucursal={cajaActual?.sucursal}
          onClose={() => setShowModal(false)}
          onSave={async (ventaId, cliente, envioEmail) => {
            setShowModal(false);
            fetchData();
            if (!ventaId) return;
            try {
              // Se pasa el cliente: si se creó desde la venta, todavía no está en la lista
              const venta = { ...(await ventasService.getById(ventaId)), _cliente: cliente };
              setVentaRegistrada({ venta, envioEmail });
            } catch {
              toast.error("La venta se registró, pero no se pudo abrir el ticket. Imprimilo desde el listado.");
            }
          }}
        />
      )}

      {whatsAppDe && (
        <EnviarWhatsApp
          titulo={`Enviar ticket ${whatsAppDe.numero_venta}`}
          telefono={(whatsAppDe._cliente || clientes.find((c) => c.id === whatsAppDe.cliente_id))?.telefono}
          mensaje={mensajeTicket(whatsAppDe, whatsAppDe._cliente || clientes.find((c) => c.id === whatsAppDe.cliente_id))}
          onClose={() => setWhatsAppDe(null)}
        />
      )}

      {emailDe && (
        <EnviarEmailModal
          titulo={`Enviar ticket ${emailDe.numero_venta}`}
          emailInicial={(emailDe._cliente || clientes.find((c) => c.id === emailDe.cliente_id))?.email}
          onEnviar={(email) => ventasService.enviarEmail(emailDe._id, email)}
          onClose={() => setEmailDe(null)}
        />
      )}

      {ventaDevolver && (
        <DevolucionModal
          venta={ventaDevolver}
          cliente={clientes.find((c) => c.id === ventaDevolver.cliente_id)}
          onClose={() => setVentaDevolver(null)}
          onHecha={(devolucion) => {
            setDevolucionHecha({ venta: ventaDevolver, devolucion });
            setVentaDevolver(null);
            fetchData();
          }}
        />
      )}

      {ventaCambio && (
        <CambioModal
          venta={ventaCambio}
          cliente={clientes.find((c) => c.id === ventaCambio.cliente_id)}
          onClose={() => setVentaCambio(null)}
          onHecho={(actualizada, devolucion) => {
            if (devolucion) setDevolucionHecha({ venta: actualizada, devolucion });
            setVentaCambio(null);
            fetchData();
          }}
        />
      )}

      {devolucionHecha && (
        <DevolucionRegistrada
          devolucion={devolucionHecha.devolucion}
          onImprimir={() =>
            imprimirDevolucion(
              devolucionHecha.venta,
              devolucionHecha.devolucion,
              clientes.find((c) => c.id === devolucionHecha.venta.cliente_id),
            )
          }
          onWhatsApp={() => setWhatsAppDevolucion(devolucionHecha)}
          onClose={() => setDevolucionHecha(null)}
        />
      )}

      {whatsAppDevolucion && (
        <EnviarWhatsApp
          titulo={`Enviar comprobante ${whatsAppDevolucion.devolucion.numero}`}
          telefono={clientes.find((c) => c.id === whatsAppDevolucion.venta.cliente_id)?.telefono}
          mensaje={mensajeDevolucion(
            whatsAppDevolucion.venta,
            whatsAppDevolucion.devolucion,
            clientes.find((c) => c.id === whatsAppDevolucion.venta.cliente_id),
          )}
          onClose={() => setWhatsAppDevolucion(null)}
        />
      )}

      {ventaDetalle && (
        <ModalDetalleVenta
          venta={ventaDetalle}
          cliente={clientes.find((c) => c.id === ventaDetalle.cliente_id)}
          onClose={() => setVentaDetalle(null)}
          onImprimir={(v) => {
            setVentaImprimir(v);
            setShowTicket(true);
          }}
        />
      )}

      {ventaRegistrada && (
        <VentaRegistrada
          venta={ventaRegistrada.venta}
          envioEmail={ventaRegistrada.envioEmail}
          emailConfigurado={emailConfigurado}
          onImprimir={() => {
            setVentaImprimir(ventaRegistrada.venta);
            setShowTicket(true);
          }}
          onWhatsApp={() => setWhatsAppDe(ventaRegistrada.venta)}
          onEmail={() => setEmailDe(ventaRegistrada.venta)}
          onClose={() => setVentaRegistrada(null)}
        />
      )}

      {showTicket && ventaImprimir && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-800">
                Ticket de Venta
              </h2>
              <button type="button"
                onClick={() => {
                  setShowTicket(false);
                  setVentaImprimir(null);
                }}
                className="p-2 hover:bg-gray-100 rounded-lg transition"
              >
                <X size={18} className="text-gray-500" />
              </button>
            </div>
            <TicketVenta
              venta={ventaImprimir}
              cliente={ventaImprimir._cliente || clientes.find((c) => c.id === ventaImprimir.cliente_id)}
            />
            <button type="button"
              onClick={() => {
                setShowTicket(false);
                setVentaImprimir(null);
              }}
              className="mt-3 w-full py-2 border border-gray-300 text-gray-700 rounded-xl text-sm hover:bg-gray-50 transition"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
