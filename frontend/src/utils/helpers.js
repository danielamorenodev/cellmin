export const formatCurrency = (amount) => {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
  }).format(amount);
};

export const formatUSD = (amount) => {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "USD",
    currencyDisplay: "code",
  }).format(amount);
};

export const formatDate = (date) => {
  return new Intl.DateTimeFormat("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(date));
};

export const formatDateTime = (date) => {
  return new Intl.DateTimeFormat("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));
};

export const ROLES = {
  ADMINISTRADOR: "administrador",
  CAJERO: "cajero",
  VENDEDOR: "vendedor",
  DEPOSITO: "deposito",
};

export const ESTADOS_REPARACION = {
  ingresada: { label: "Ingresada", color: "bg-blue-100 text-blue-800" },
  en_reparacion: {
    label: "En Reparación",
    color: "bg-yellow-100 text-yellow-800",
  },
  lista: { label: "Lista para Entregar", color: "bg-green-100 text-green-800" },
  entregada: { label: "Entregada", color: "bg-gray-100 text-gray-800" },
};

export const ESTADOS_REP = {
  en_diagnostico: {
    label: "En diagnóstico",
    color: "bg-gray-100 text-gray-700",
  },
  ingresada: { label: "Ingresada", color: "bg-blue-100 text-blue-700" },
  en_reparacion: {
    label: "En reparación",
    color: "bg-yellow-100 text-yellow-700",
  },
  lista: { label: "Lista para entregar", color: "bg-green-100 text-green-700" },
  entregada: { label: "Entregada", color: "bg-gray-100 text-gray-700" },
  cancelada: { label: "Cancelada", color: "bg-red-100 text-red-700" },
};

export const METODOS_PAGO = [
  { value: "efectivo", label: "Efectivo" },
  { value: "transferencia", label: "Transferencia" },
  { value: "debito", label: "Débito" },
  { value: "credito", label: "Crédito" },
  { value: "usd", label: "Dólares (US$)" },
];

// Pagos que no son dinero: saldo a favor del cliente y lo entregado en un cambio
const OTROS_MEDIOS = { saldo: "Saldo a favor", "saldo a favor": "Saldo a favor", cambio: "A cuenta por cambio" };
export const nombreMedio = (valor) =>
  METODOS_PAGO.find((m) => m.value === valor)?.label || OTROS_MEDIOS[valor] || valor;

// ---- Fecha estimada de entrega de reparaciones ("AAAA-MM-DD") ----
const dosDigitos = (n) => String(n).padStart(2, "0");
export const fechaLocalISO = (d = new Date()) =>
  `${d.getFullYear()}-${dosDigitos(d.getMonth() + 1)}-${dosDigitos(d.getDate())}`;
export const sumarDias = (dias, d = new Date()) => {
  const r = new Date(d);
  r.setDate(r.getDate() + dias);
  return fechaLocalISO(r);
};
// "2026-11-03" -> "03/11/2026"
export const formatFechaISO = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const ESTADOS_EN_CURSO = ["en_diagnostico", "ingresada", "en_reparacion"];
// Días de atraso de una orden que todavía no está lista (0 = en término)
export const diasAtraso = (r) => {
  if (!r?.fecha_estimada_entrega || !ESTADOS_EN_CURSO.includes(r.estado)) return 0;
  const [a, m, d] = r.fecha_estimada_entrega.split("-").map(Number);
  const estimada = new Date(a, m - 1, d);
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((hoy - estimada) / 86400000));
};

// Motivos de los movimientos de stock, como se muestran en pantalla
export const MOTIVOS_STOCK = {
  ajuste_manual: "Ajuste manual",
  devolucion: "Devolución",
  perdida: "Pérdida / Rotura",
  inventario: "Conteo de inventario",
  compra: "Ingreso de mercadería",
  cancelacion_compra: "Anulación de ingreso",
  venta: "Venta",
  cancelacion_venta: "Cancelación de venta",
  devolucion_venta: "Devolución de venta",
  remito_salida: "Remito: envío a otra sucursal",
  remito_entrada: "Remito: recibido de otra sucursal",
};

export const SUCURSALES = [
  { value: "sucursal_1", label: "Sucursal 1" },
  { value: "sucursal_2", label: "Sucursal 2" },
];

export const nombreSucursal = (valor) =>
  SUCURSALES.find((s) => s.value === valor)?.label || valor || "-";

// Stock / mínimo de un producto o variante en una sucursal.
// Con sucursal vacía devuelve el total de todas las sucursales.
export const stockEn = (item, sucursal) => {
  if (!item) return 0;
  if (!sucursal) return item.stock_actual ?? 0;
  return item.stock_sucursal?.[sucursal] ?? 0;
};
export const minimoEn = (item, sucursal) => {
  if (!item) return 0;
  if (!sucursal) return item.stock_minimo ?? 0;
  return item.stock_minimo_sucursal?.[sucursal] ?? 0;
};

// Alerta de reposición: el stock llegó al mínimo o está por debajo.
// Un mínimo de 0 significa "sin mínimo configurado" y no genera alerta.
export const bajoMinimo = (item, sucursal) => {
  const minimo = minimoEn(item, sucursal);
  return minimo > 0 && stockEn(item, sucursal) <= minimo;
};

// IMEI de un celular: 15 números, el último es un dígito verificador (Luhn).
// El lector o la caja pueden traer espacios o guiones: se dejan solo los números.
export const normalizarImei = (texto) => String(texto ?? "").replace(/\D/g, "");
export const imeiValido = (imei) => {
  if (!/^\d{15}$/.test(imei || "")) return false;
  let suma = 0;
  [...imei].reverse().forEach((c, i) => {
    let d = Number(c);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    suma += d;
  });
  return suma % 10 === 0;
};

// ¿La categoría es de celulares?
export const esCategoriaCelulares = (categorias, id) =>
  /celular/i.test(categorias.find((c) => c.id === id)?.nombre || "");

// Ids elegidos en un filtro de varias opciones (guardados como "a,b,c")
export const idsFiltro = (value) => (value ? value.split(",") : []);

export const formatInputMoneda = (valor) => {
  // Permitir solo números, punto y coma
  const limpio = valor.replace(/[^\d.,]/g, "");

  // Separar parte entera y decimal
  const partes = limpio.replace(",", ".").split(".");
  const entera = partes[0].replace(/\./g, "");
  const decimal = partes.length > 1 ? partes[1].slice(0, 2) : null;

  // Formatear parte entera con puntos de miles
  const enteraFormateada = entera
    ? new Intl.NumberFormat("es-AR").format(parseInt(entera))
    : "";

  return decimal !== null ? `${enteraFormateada},${decimal}` : enteraFormateada;
};

export const parsearMoneda = (valor) => {
  if (!valor) return 0;
  // Quitar puntos de miles y reemplazar coma decimal por punto
  const limpio = valor.replace(/\./g, "").replace(",", ".");
  return parseFloat(limpio) || 0;
};

// Interpreta el texto guardado en venta.metodo_pago.
// Pago simple: "efectivo"
// Pago mixto:  "efectivo: $ 10.000,00 + transferencia: $ 10.000,00"
export const parsearMetodoPago = (texto) => {
  if (!texto) return { esMixto: false, partes: [] };
  const partes = texto.split(" + ").map((parte) => {
    const [metodo, ...resto] = parte.split(": ");
    // "credito (Visa 3 cuotas)": medio y, entre paréntesis, la tarjeta
    const [, clave, detalle] = metodo.trim().match(/^([^(]+?)\s*(?:\((.*)\))?$/) || [null, metodo.trim()];
    const nombre = nombreMedio(clave);
    return {
      metodo: detalle ? `${nombre} (${detalle})` : nombre,
      monto: resto.length ? resto.join(": ") : null,
    };
  });
  return { esMixto: partes.length > 1, partes };
};


// Cómo se pagó una venta, para mostrar en pantalla y en el ticket.
// Las ventas con dólares guardan los US$ recibidos y el vuelto en pesos.
export const describirPago = (venta) => {
  const etiqueta = nombreMedio;
  const detallar = (venta.pagos || []).some((p) => ["usd", "saldo", "cambio"].includes(p.metodo));
  if (!detallar) {
    return { texto: venta.metodo_pago, partes: null, vuelto: 0 };
  }
  const partes = venta.pagos.map((p) => ({
    metodo: textoTarjeta(p) ? `${etiqueta(p.metodo)} (${textoTarjeta(p)})` : etiqueta(p.metodo),
    monto:
      p.metodo === "usd"
        ? `${formatUSD(p.usd)} (= ${formatCurrency(p.monto)})`
        : formatCurrency(p.monto),
  }));
  return {
    texto: partes.map((p) => `${p.metodo}: ${p.monto}`).join(" + "),
    partes,
    vuelto: venta.vuelto || 0,
  };
};

// Tarjeta de un pago: "Visa 3 cuotas" / "Visa"
export const textoTarjeta = (pago) =>
  !pago?.tarjeta
    ? ""
    : pago.metodo === "credito" && (pago.cuotas || 1) > 1
      ? `${pago.tarjeta} ${pago.cuotas} cuotas`
      : pago.tarjeta;

// Medio de pago de un cobro de reparación; si fue en dólares, cuántos, y si
// fue con tarjeta, cuál
export const etiquetaPago = (pago) =>
  pago.metodo === "usd" && pago.usd != null
    ? `Dólares (${formatUSD(pago.usd)})`
    : pago.tarjeta
      ? `${METODOS_PAGO.find((m) => m.value === pago.metodo)?.label || pago.metodo} (${textoTarjeta(pago)})`
      : pago.metodo;

// Recargo de un pago con tarjeta de crédito en cuotas, sobre "base" pesos
export const recargoTarjeta = (pago, tarjetas, base) => {
  if (pago?.metodo !== "credito" || !pago.tarjeta_id) return { pct: 0, monto: 0 };
  const t = tarjetas.find((x) => x.id === pago.tarjeta_id);
  const plan = t?.planes.find((p) => p.cuotas === Number(pago.cuotas || 1));
  const pct = plan?.recargo || 0;
  return { pct, monto: Math.round(base * pct) / 100 };
};

// Efectivo y dólares van una sola vez por cobro; tarjetas y transferencias
// se pueden repetir (por ejemplo, dos tarjetas distintas)
export const MEDIOS_UNICOS = ["efectivo", "usd"];

// Nombre de los campos para los errores de validación del servidor
const CAMPOS_ERROR = {
  email: "El email",
  nombre: "El nombre",
  password: "La contraseña",
  sucursales: "Las sucursales",
  precio: "El precio",
  telefono: "El teléfono",
  precio_venta: "El precio de venta",
  precio_costo: "El costo",
  precio_venta_usd: "El precio de venta en US$",
  precio_costo_usd: "El costo en US$",
  monto: "El monto",
  monto_inicial: "El monto inicial",
  dejar_en_caja: "Lo que queda en caja",
  garantia_dias: "La garantía",
  motivo: "El motivo",
  cantidad: "La cantidad",
  dni: "El DNI",
  cuit: "El CUIT",
  imei: "El IMEI",
};

// Mensajes de validación del servidor (vienen en inglés) en castellano
const traducirValidacion = (msg) =>
  msg
    .replace(/^Input should be greater than or equal to (\S+)$/, "tiene que ser $1 o más")
    .replace(/^Input should be greater than (\S+)$/, "tiene que ser mayor a $1")
    .replace(/^Input should be less than or equal to (\S+)$/, "tiene que ser $1 o menos")
    .replace(/^Field required$/, "es obligatorio")
    .replace(/^Input should be a valid (number|integer).*$/, "tiene que ser un número");

// Texto claro para mostrar el error de una llamada a la API. El servidor
// manda "detail" como texto, o como lista cuando un dato no es válido (422).
export const mensajeError = (error, porDefecto = "Ocurrió un error") => {
  const detail = error?.response?.data?.detail;
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail) && detail.length) {
    const d = detail[0];
    const campo = Array.isArray(d.loc) ? d.loc[d.loc.length - 1] : "";
    if (campo === "email") return "El email no es válido";
    const msg = traducirValidacion(String(d.msg || "").replace(/^Value error, /, ""));
    return CAMPOS_ERROR[campo] ? `${CAMPOS_ERROR[campo]}: ${msg}` : msg || porDefecto;
  }
  if (!error?.response) return "No hay conexión con el servidor";
  return porDefecto;
};

// Texto del saldo de un proveedor: deuda, a favor o al día
export const textoSaldo = (saldo) => {
  if (saldo > 0.009) return { texto: `Se le debe ${formatCurrency(saldo)}`, color: "text-red-700" };
  if (saldo < -0.009) return { texto: `A favor ${formatCurrency(-saldo)}`, color: "text-green-700" };
  return { texto: "Al día", color: "text-gray-500" };
};

// "AAAA-MM-DD" de un filtro de fechas como fecha LOCAL (new Date("AAAA-MM-DD")
// la toma en UTC: en Argentina queda en el día anterior a las 21 h)
export const fechaLocal = (texto, finDelDia = false) => {
  const [a, m, d] = String(texto).split("-").map(Number);
  return finDelDia ? new Date(a, m - 1, d, 23, 59, 59, 999) : new Date(a, m - 1, d);
};

// Búsqueda de productos por nombre, código de barras (también el de cada
// variante) o nombre de variante. Devuelve null si no coincide, o la lista de
// variantes que coinciden (vacía si coincide el producto en sí).
const sinAcentos = (t) =>
  String(t ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
// Código de barras o SKU comparable: sin espacios ni guiones, en minúscula
export const normalCodigo = (c) => String(c ?? "").replace(/[\s-]/g, "").toLowerCase();

// ¿El código coincide con lo buscado? Igual (con letras o no: lector de códigos)
// o, si se escriben al menos 3 números, que los contenga
export function coincideCodigo(codigo, texto) {
  const q = normalCodigo(texto);
  const c = normalCodigo(codigo);
  if (!q || !c) return false;
  return c === q || (/^\d{3,}$/.test(q) && c.includes(q));
}

// En un buscador donde se escanea: al Enter el texto queda seleccionado, así
// el próximo escaneo lo reemplaza en vez de escribirse a continuación
export function seleccionarAlEscanear(e) {
  if (e.key !== "Enter") return;
  e.preventDefault();
  e.currentTarget.select();
}

export function buscarEnProducto(producto, texto) {
  const q = sinAcentos(texto);
  if (!q) return [];
  const coincide = (c) => coincideCodigo(c, texto);
  const variantes = (producto.variantes || [])
    .filter((v) => coincide(v.codigo_barras) || coincide(v.sku) || sinAcentos(v.nombre).includes(q))
    .map((v) => v.nombre);
  if (variantes.length) return variantes;
  if (sinAcentos(producto.nombre).includes(q) || coincide(producto.codigo_barras) || coincide(producto.sku))
    return [];
  return null;
}

// Precio cambiado a mano (venta u orden): distinto del de lista
export function precioCambiado(valor, lista) {
  return valor !== "" && valor != null && lista != null && Math.abs(Number(valor) - Number(lista)) > 0.005;
}
