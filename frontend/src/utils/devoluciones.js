import toast from "react-hot-toast";
import { formatCurrency, formatDateTime, formatUSD } from "./helpers";

export const METODOS_DEVOLUCION = [
  { value: "efectivo", label: "Efectivo" },
  { value: "transferencia", label: "Transferencia" },
  { value: "debito", label: "Débito (a la tarjeta)" },
  { value: "credito", label: "Crédito (a la tarjeta)" },
  { value: "usd", label: "Dólares" },
  { value: "saldo", label: "Saldo a favor (del cliente)" },
];
// Lo pagado con lo entregado en un cambio se devuelve, por defecto, en efectivo
const EQUIVALE = { cambio: "efectivo" };
export const nombreMetodo = (m) =>
  m === "varios"
    ? "Varios medios"
    : m === "cambio"
      ? "Cambio"
      : METODOS_DEVOLUCION.find((x) => x.value === m)?.label.split(" (")[0] || m;

// Medios por los que se puede devolver (saldo a favor, solo si la venta tiene cliente)
export const mediosDevolucion = (conCliente) => METODOS_DEVOLUCION.filter((m) => conCliente || m.value !== "saldo");

const redondear = (n) => Math.round((n + 1e-9) * 100) / 100;

// Medios de una devolución (las viejas tenían un solo "metodo")
export const pagosDeDevolucion = (d) =>
  d.pagos?.length ? d.pagos : [{ metodo: d.metodo || "efectivo", monto: d.monto || 0 }];

// "$ 30.000,00 en efectivo + US$ 20,00 en dólares"
export const textoPagos = (pagos) =>
  pagos.length
    ? pagos
        .map((p) =>
          p.metodo === "usd"
            ? `${formatUSD(p.usd || 0)} en dólares`
            : `${formatCurrency(p.monto)} en ${nombreMetodo(p.metodo).toLowerCase()}`,
        )
        .join(" + ")
    : formatCurrency(0);

// Lo devuelto al cliente (en un cambio, sin la parte que pagó lo que se llevó)
export const pagosDevueltos = (d) => pagosDeDevolucion(d).filter((p) => !p.por_cambio);
export const textoDevolucion = (d) => textoPagos(pagosDevueltos(d));

// Cómo terminó un cambio: "Pagó la diferencia: $ 4.500" / "Se le devolvieron ..." / "Quedó saldo a favor: ..."
export function resultadoCambio(d) {
  const c = d.cambio || {};
  if (c.sobrante > 0.005) {
    return c.destino === "saldo"
      ? `Quedó como saldo a favor: ${formatCurrency(c.sobrante)}`
      : `Se le devolvieron ${textoPagos(pagosDevueltos(d))}`;
  }
  return c.cobrado > 0.005 ? `Pagó la diferencia: ${formatCurrency(c.cobrado)}` : "Sin diferencia de precio";
}

// Medios con que se cobró la venta (las viejas: desde el texto de metodo_pago)
function pagosDeVenta(venta) {
  if (venta.pagos?.length) return venta.pagos;
  const texto = String(venta.metodo_pago || "efectivo");
  if (!texto.includes("+")) return [{ metodo: texto.split(" ")[0], monto: venta.total }];
  return texto
    .split("+")
    .filter((parte) => parte.includes(":"))
    .map((parte) => {
      const [metodo, monto] = parte.split(":");
      return { metodo: metodo.trim(), monto: parseFloat(monto.replace(/[$\s.]/g, "").replace(",", ".")) || 0 };
    });
}

// Dólar con que se cobró la venta (null si no se cobró en dólares)
export const cotizacionDeVenta = (venta) =>
  pagosDeVenta(venta).find((p) => p.metodo === "usd" && p.cotizacion)?.cotizacion || venta.cotizacion_usd || null;

// Lo que pagó por cada medio y todavía no se le devolvió (igual que el servidor).
// El vuelto en pesos se descuenta primero del efectivo y después de los dólares.
export function disponiblePorMetodo(venta) {
  const disp = {};
  for (const p of pagosDeVenta(venta)) {
    const f = (disp[EQUIVALE[p.metodo] || p.metodo] ||= { monto: 0, usd: 0 });
    f.monto += p.monto || 0;
    f.usd += p.usd || 0;
  }
  let vuelto = venta.vuelto || 0;
  for (const metodo of ["efectivo", "usd"]) {
    if (vuelto <= 0 || !disp[metodo]) continue;
    const f = disp[metodo];
    const sale = Math.min(vuelto, f.monto);
    if (metodo === "usd" && f.monto > 0) f.usd -= (f.usd * sale) / f.monto;
    f.monto -= sale;
    vuelto -= sale;
  }
  for (const d of venta.devoluciones || []) {
    for (const p of pagosDeDevolucion(d)) {
      const f = (disp[EQUIVALE[p.metodo] || p.metodo] ||= { monto: 0, usd: 0 });
      f.monto -= p.monto || 0;
      f.usd -= p.usd || 0;
    }
  }
  return Object.fromEntries(Object.entries(disp).filter(([, f]) => f.monto > 0.005));
}

// El monto repartido entre los medios con que pagó, en proporción a lo que
// queda de cada uno. En dólares, a la cotización de la venta.
export function repartoSugerido(venta, monto) {
  if (!(monto > 0)) return [];
  const disp = disponiblePorMetodo(venta);
  const metodos = Object.keys(disp);
  const total = metodos.reduce((s, m) => s + disp[m].monto, 0);
  if (total <= 0) return [{ metodo: "efectivo", monto: redondear(monto) }];
  const cot = cotizacionDeVenta(venta);
  let asignado = 0;
  const pagos = [];
  metodos.forEach((metodo, i) => {
    const parte = i === metodos.length - 1 ? redondear(monto - asignado) : redondear((monto * disp[metodo].monto) / total);
    asignado += parte;
    if (parte <= 0) return;
    pagos.push(metodo === "usd" ? { metodo, monto: parte, usd: cot ? redondear(parte / cot) : 0 } : { metodo, monto: parte });
  });
  return pagos;
}

// Lo que pagó el cliente por unidad (como el servidor): los recargos se
// reparten entre todos los productos; el descuento por medio de pago, solo
// entre los que lo llevaron (no entre los "sin descuento").
export const precioPagado = (venta, item) => {
  if (!item.cantidad) return 0;
  const items = venta.items || [];
  const suma = items.reduce((s, i) => s + (i.subtotal || 0), 0);
  if (suma <= 0) return 0;
  const descuento = venta.descuento || 0;
  const recargos = venta.total - (suma - descuento);
  const conDescuento = items.filter((i) => !i.sin_descuento).reduce((s, i) => s + (i.subtotal || 0), 0);
  let pagado = item.subtotal + (recargos * item.subtotal) / suma;
  if (descuento && conDescuento > 0 && !item.sin_descuento) pagado -= (descuento * item.subtotal) / conDescuento;
  return pagado / item.cantidad;
};

// Filas para elegir lo que entrega el cliente: cantidad, si vuelve al stock e IMEI
export const filasDevueltos = (venta) => (venta.items || []).map(() => ({ cantidad: 0, vuelveStock: true, imeis: [] }));

// Unidades ya devueltas de cada producto de la venta (por posición)
export function devueltasPorItem(venta) {
  const devueltas = (venta.items || []).map(() => 0);
  for (const d of venta.devoluciones || []) {
    for (const it of d.items || []) if (devueltas[it.indice] != null) devueltas[it.indice] += it.cantidad;
  }
  return devueltas;
}

// ¿Queda algo para devolver?
export const quedaParaDevolver = (venta) => {
  const devueltas = devueltasPorItem(venta);
  return (venta.items || []).some((it, i) => it.cantidad - devueltas[i] > 0);
};

// Venta de un cambio: por qué el total no coincide con el precio de lista.
// Lo entregado a cuenta vale lo que el cliente pagó por eso, con el recargo o
// el descuento que tuvo en la compra original. null si no hay diferencia.
export function desgloseCambio(venta, { conNumero = true } = {}) {
  const aCuenta = (venta.pagos || []).find((p) => p.metodo === "cambio");
  if (!venta.cambio_de || !aCuenta) return null;
  const ajuste = Math.round((aCuenta.monto - aCuenta.base) * 100) / 100;
  if (Math.abs(ajuste) < 0.005) return null;
  const origen = `pagado en la compra original${conNumero ? ` (${venta.cambio_de.numero_venta})` : ""}`;
  return `Precio de lista ${formatCurrency(venta.subtotal)} · ${
    ajuste > 0 ? `+ ${formatCurrency(ajuste)} de recargo` : `− ${formatCurrency(-ajuste)} de descuento`
  } ${origen}`;
}

// Estado de una venta para mostrar: { texto, color }
export function estadoVenta(venta) {
  if (venta.estado !== "completada") return { texto: "Cancelada", color: "bg-red-100 text-red-700" };
  const devs = venta.devoluciones || [];
  if (!devs.length) return { texto: "Completada", color: "bg-green-100 text-green-700" };
  const soloCambios = devs.every((d) => d.tipo === "cambio");
  const queda = quedaParaDevolver(venta);
  return {
    texto: soloCambios ? (queda ? "Con cambio" : "Cambiada") : queda ? "Con devolución" : "Devuelta",
    color: "bg-orange-100 text-orange-700",
  };
}

// Datos de cada local para el comprobante (los mismos del ticket)
const LOCALES = {
  sucursal_1: ["Cellmin — General Paz", "25 de Mayo 1337"],
  sucursal_2: ["Cellmin — Yofre Norte", "Alsina 2202"],
};
const escapar = (t) =>
  String(t ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// Comprobante de devolución (ticket de 80 mm, como el de la venta)
export function imprimirDevolucion(venta, devolucion, cliente) {
  const esCambio = devolucion.tipo === "cambio";
  const [local, direccion] = LOCALES[venta.sucursal] || LOCALES.sucursal_1;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esCambio ? "Cambio" : "Devolución"} ${escapar(devolucion.numero)}</title>
  <style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:monospace;font-size:12px;width:80mm;padding:8px}
  .c{text-align:center}.b{font-weight:bold}.g{font-size:16px}.s{font-size:11px}.d{border-top:1px dashed #000;margin:6px 0}
  .r{display:flex;justify-content:space-between;margin:2px 0}@page{size:80mm auto;margin:0}</style></head><body>
  <div class="c"><p class="b g">CELLMIN</p><p class="s">${local}</p><p class="s">${direccion}</p></div><div class="d"></div>
  <p class="b">COMPROBANTE DE ${esCambio ? "CAMBIO" : "DEVOLUCIÓN"} ${escapar(devolucion.numero)}</p>
  <p>Fecha: ${formatDateTime(devolucion.fecha)}</p>
  <p>Venta: ${escapar(venta.numero_venta)} del ${formatDateTime(venta.fecha)}</p>
  ${cliente ? `<p>Cliente: ${escapar(cliente.nombre)} ${escapar(cliente.apellido)}</p>` : ""}
  ${devolucion.usuario_nombre ? `<p>Atendió: ${escapar(devolucion.usuario_nombre)}</p>` : ""}
  <div class="d"></div>
  ${devolucion.items
    .map(
      (i) => `<p class="b">${escapar(i.nombre_producto)}</p>
    ${(i.imeis || []).map((x) => `<p>IMEI: ${escapar(x)}</p>`).join("")}
    <div class="r"><span>${i.cantidad} unidad(es)</span><span>${formatCurrency(i.monto || 0)}</span></div>`,
    )
    .join("")}
  <div class="d"></div>
  ${
    esCambio
      ? `<p class="b">SE LLEVA</p>
    ${(devolucion.cambio?.items || [])
      .map(
        (i) => `<p class="b">${escapar(i.nombre_producto)}${i.variante_nombre ? ` (${escapar(i.variante_nombre)})` : ""}</p>
      ${(i.imeis || []).map((x) => `<p>IMEI: ${escapar(x)}</p>`).join("")}
      <div class="r"><span>${i.cantidad} unidad(es)</span><span>${formatCurrency(i.subtotal || 0)}</span></div>`,
      )
      .join("")}
    ${devolucion.cambio?.numero_venta ? `<p>Venta ${escapar(devolucion.cambio.numero_venta)}</p>` : ""}
    <div class="d"></div><p class="b">${escapar(resultadoCambio(devolucion))}</p>`
      : `<div class="r b g"><span>DEVUELTO:</span><span>${formatCurrency(devolucion.monto)}</span></div>
  ${pagosDeDevolucion(devolucion)
    .map(
      (p) =>
        `<div class="r"><span>En ${escapar(nombreMetodo(p.metodo).toLowerCase())}:</span><span>${
          p.metodo === "usd" ? formatUSD(p.usd || 0) : formatCurrency(p.monto)
        }</span></div>`,
    )
    .join("")}`
  }
  ${devolucion.motivo ? `<p>Motivo: ${escapar(devolucion.motivo)}</p>` : ""}
  <div class="d"></div><div class="c s"><p>Comprobante no válido como factura</p></div></body></html>`;
  const ventana = window.open("", "_blank", "width=400,height=700");
  if (!ventana) return toast.error("El navegador bloqueó la ventana de impresión");
  ventana.document.write(html);
  ventana.document.close();
  setTimeout(() => {
    ventana.focus();
    ventana.print();
  }, 800);
}

