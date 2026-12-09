// Lista de precios: precio de cada producto según el medio de pago, calculado
// sobre el precio de lista (precio de venta). Contado: descuento o recargo de
// cada medio (Medios de pago). Crédito: recargo del plan de cuotas de la tarjeta.
import * as XLSX from "xlsx";
import { saveAs } from "file-saver";

export const MEDIOS_CONTADO = [
  { id: "efectivo", label: "Efectivo" },
  { id: "transferencia", label: "Transferencia" },
  { id: "debito", label: "Débito" },
];

const redondear = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// Precio con un % de ajuste (negativo = descuento, positivo = recargo)
export const conAjuste = (base, pct) => (base == null ? null : redondear(base * (1 + (Number(pct) || 0) / 100)));

// "−10 %", "+15 %", "" (sin ajuste)
export const textoAjuste = (pct) => {
  const n = Number(pct) || 0;
  if (!n) return "";
  return `${n < 0 ? "−" : "+"}${Math.abs(n).toLocaleString("es-AR")} %`;
};

export const textoPlan = (cuotas) => (cuotas === 1 ? "1 pago" : `${cuotas} cuotas`);

// Precio con un plan de crédito: total y valor de cada cuota
export const conPlan = (base, plan) => {
  const total = conAjuste(base, plan.recargo);
  return total == null ? null : { total, cuota: redondear(total / plan.cuotas) };
};

// Una fila por producto o, si las variantes tienen precios distintos, una por
// variante. Productos con precio en dólares traen también la lista en US$.
export function filasLista(productos, categorias) {
  const nombreCat = Object.fromEntries((categorias || []).map((c) => [c.id, c.nombre]));
  const filas = [];
  for (const p of productos) {
    if (p.activo === false) continue;
    const enUsd = !!p.precio_en_usd;
    const base = {
      producto_id: p.id,
      producto: p.nombre,
      categoria: nombreCat[p.categoria_id] || "",
      en_usd: enUsd,
    };
    const variantes = p.tiene_variantes ? p.variantes || [] : [];
    const precio = (x) => ({
      lista: x.precio_venta ?? 0,
      lista_usd: enUsd && x.precio_venta_usd != null ? x.precio_venta_usd : null,
    });
    const iguales =
      variantes.length > 0 &&
      variantes.every((v) => v.precio_venta === variantes[0].precio_venta && v.precio_venta_usd === variantes[0].precio_venta_usd);
    if (variantes.length && !iguales) {
      for (const v of variantes) {
        filas.push({
          ...base,
          id: `${p.id}:${v.nombre}`,
          variante: v.nombre,
          codigos: [v.codigo_barras].filter(Boolean),
          stock: v.stock_actual ?? 0,
          ...precio(v),
        });
      }
    } else {
      filas.push({
        ...base,
        id: p.id,
        variante: variantes.length ? `${variantes.length} variantes, mismo precio` : "",
        variantes: variantes.map((v) => v.nombre),
        codigos: [p.codigo_barras, ...variantes.map((v) => v.codigo_barras)].filter(Boolean),
        stock: variantes.length ? variantes.reduce((s, v) => s + (v.stock_actual ?? 0), 0) : p.stock_actual ?? 0,
        ...precio(variantes[0] || p),
      });
    }
  }
  return filas;
}

const sinAcentos = (t) =>
  String(t ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

// Búsqueda por nombre (producto o variante), categoría o código de barras
export function coincide(fila, texto) {
  const q = sinAcentos(texto);
  if (!q) return true;
  const codigo = q.replace(/[\s-]/g, "");
  if (/^\d{3,}$/.test(codigo) && fila.codigos.some((c) => String(c).replace(/[\s-]/g, "").includes(codigo))) return true;
  return [fila.producto, fila.variante, ...(fila.variantes || [])].some((t) => sinAcentos(t).includes(q));
}

// ── Excel ──
// Hoja "Contado" (lista, efectivo, transferencia y débito, en pesos y en US$
// para los productos en dólares) y una hoja por tarjeta de crédito con la
// cuota y el total de cada plan.
const FORMATO_PESOS = '"$" #,##0.00';
const FORMATO_USD = '"US$" #,##0.00';

function hoja(titulo, subtitulo, encabezados, filas, formatos, anchos) {
  const ws = XLSX.utils.aoa_to_sheet([[titulo], [subtitulo], [], encabezados, ...filas]);
  // Formato de moneda en cada columna con importes
  filas.forEach((fila, i) => {
    fila.forEach((valor, j) => {
      if (formatos[j] && typeof valor === "number") {
        const celda = ws[XLSX.utils.encode_cell({ r: i + 4, c: j })];
        if (celda) celda.z = formatos[j];
      }
    });
  });
  ws["!cols"] = anchos.map((wch) => ({ wch }));
  ws["!autofilter"] = { ref: XLSX.utils.encode_range({ r: 3, c: 0 }, { r: 3 + filas.length, c: encabezados.length - 1 }) };
  return ws;
}

const nombreHoja = (t, usados) => {
  let n = t.replace(/[[\]:*?/\\]/g, " ").slice(0, 31);
  for (let i = 2; usados.has(n); i++) n = `${t.slice(0, 28)} ${i}`;
  usados.add(n);
  return n;
};

export function exportarListaExcel({ filas, ajustes, tarjetas, cotizacion }) {
  const hoy = new Date().toLocaleDateString("es-AR");
  const hayUsd = filas.some((f) => f.lista_usd != null);
  const detalle =
    `Al ${hoy}` +
    (cotizacion ? ` · Dólar $ ${cotizacion.toLocaleString("es-AR")}` : "") +
    " · " +
    MEDIOS_CONTADO.map((m) => `${m.label} ${textoAjuste(ajustes[m.id]) || "sin ajuste"}`).join(" · ");
  const usados = new Set();
  const wb = XLSX.utils.book_new();

  // Contado
  const encabezados = ["Producto", "Variante", "Categoría", "Lista $", ...MEDIOS_CONTADO.map((m) => `${m.label} $`)];
  if (hayUsd) encabezados.push("Lista US$", ...MEDIOS_CONTADO.map((m) => `${m.label} US$`));
  const datos = filas.map((f) => {
    const fila = [f.producto, f.variante, f.categoria, f.lista, ...MEDIOS_CONTADO.map((m) => conAjuste(f.lista, ajustes[m.id]))];
    if (hayUsd)
      fila.push(
        f.lista_usd ?? "",
        ...MEDIOS_CONTADO.map((m) => (f.lista_usd != null ? conAjuste(f.lista_usd, ajustes[m.id]) : "")),
      );
    return fila;
  });
  const formatos = encabezados.map((e) => (e.endsWith(" US$") ? FORMATO_USD : e.endsWith(" $") ? FORMATO_PESOS : null));
  const anchos = encabezados.map((e, i) => (i === 0 ? 38 : i === 1 ? 24 : i === 2 ? 18 : 15));
  XLSX.utils.book_append_sheet(
    wb,
    hoja("Lista de precios — Contado", detalle, encabezados, datos, formatos, anchos),
    nombreHoja("Contado", usados),
  );

  // Una hoja por tarjeta de crédito
  for (const t of tarjetas) {
    const planes = t.planes;
    const enc = ["Producto", "Variante", "Lista $"];
    for (const p of planes) {
      if (p.cuotas > 1) enc.push(`${textoPlan(p.cuotas)}: cuota $`);
      enc.push(`${textoPlan(p.cuotas)}: total $`);
    }
    if (hayUsd) for (const p of planes) enc.push(`${textoPlan(p.cuotas)}: total US$`);
    const filasT = filas.map((f) => {
      const fila = [f.producto, f.variante, f.lista];
      for (const p of planes) {
        const r = conPlan(f.lista, p);
        if (p.cuotas > 1) fila.push(r.cuota);
        fila.push(r.total);
      }
      if (hayUsd) for (const p of planes) fila.push(f.lista_usd != null ? conPlan(f.lista_usd, p).total : "");
      return fila;
    });
    const recargos = planes.map((p) => `${textoPlan(p.cuotas)} ${textoAjuste(p.recargo) || "sin recargo"}`).join(" · ");
    XLSX.utils.book_append_sheet(
      wb,
      hoja(
        `Lista de precios — Crédito ${t.nombre}`,
        `Al ${hoy} · ${recargos}`,
        enc,
        filasT,
        enc.map((e) => (e.endsWith(" US$") ? FORMATO_USD : e.endsWith(" $") ? FORMATO_PESOS : null)),
        enc.map((e, i) => (i === 0 ? 38 : i === 1 ? 24 : 17)),
      ),
      nombreHoja(`Crédito ${t.nombre}`, usados),
    );
  }

  const buffer = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  saveAs(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `lista-de-precios-${hoy.replace(/\//g, "-")}.xlsx`,
  );
}
