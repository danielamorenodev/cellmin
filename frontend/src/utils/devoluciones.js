import toast from "react-hot-toast";
import { formatCurrency, formatDateTime, formatUSD } from "./helpers";

export const METODOS_DEVOLUCION = [
  { value: "efectivo", label: "Efectivo" },
  { value: "transferencia", label: "Transferencia" },
  { value: "debito", label: "Débito (a la tarjeta)" },
  { value: "credito", label: "Crédito (a la tarjeta)" },
  { value: "usd", label: "Dólares" },
];
export const nombreMetodo = (m) =>
  m === "varios" ? "Varios medios" : METODOS_DEVOLUCION.find((x) => x.value === m)?.label.split(" (")[0] || m;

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

export const textoDevolucion = (d) => textoPagos(pagosDeDevolucion(d));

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
    const f = (disp[p.metodo] ||= { monto: 0, usd: 0 });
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
      const f = (disp[p.metodo] ||= { monto: 0, usd: 0 });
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
  const [local, direccion] = LOCALES[venta.sucursal] || LOCALES.sucursal_1;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Devolución ${escapar(devolucion.numero)}</title>
  <style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:monospace;font-size:12px;width:80mm;padding:8px}
  .c{text-align:center}.b{font-weight:bold}.g{font-size:16px}.s{font-size:11px}.d{border-top:1px dashed #000;margin:6px 0}
  .r{display:flex;justify-content:space-between;margin:2px 0}@page{size:80mm auto;margin:0}</style></head><body>
  <div class="c"><p class="b g">CELLMIN</p><p class="s">${local}</p><p class="s">${direccion}</p></div><div class="d"></div>
  <p class="b">COMPROBANTE DE DEVOLUCIÓN ${escapar(devolucion.numero)}</p>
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
  <div class="r b g"><span>DEVUELTO:</span><span>${formatCurrency(devolucion.monto)}</span></div>
  ${pagosDeDevolucion(devolucion)
    .map(
      (p) =>
        `<div class="r"><span>En ${escapar(nombreMetodo(p.metodo).toLowerCase())}:</span><span>${
          p.metodo === "usd" ? formatUSD(p.usd || 0) : formatCurrency(p.monto)
        }</span></div>`,
    )
    .join("")}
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

