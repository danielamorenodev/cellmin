import JsBarcode from "jsbarcode";

// Etiquetas con código de barras para la impresora de etiquetas:
// 62 × 29 mm (rectangular chica, precortada). Cada etiqueta lleva el nombre
// del producto (y la variante) y el código de barras con su número debajo.
export const ETIQUETA_ANCHO_MM = 62;
export const ETIQUETA_ALTO_MM = 29;
export const MAX_ETIQUETAS = 300; // por impresión, para no trabar el navegador

const escapar = (t) =>
  String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Código de barras CODE128 como SVG (lo lee cualquier lector, con números o letras)
export function svgCodigo(codigo) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  JsBarcode(svg, String(codigo), {
    format: "CODE128",
    width: 2,
    height: 60,
    margin: 0,
    displayValue: true,
    fontSize: 18,
    textMargin: 2,
    font: "Arial",
  });
  // Que se adapte al lugar de la etiqueta sin deformarse
  const w = svg.getAttribute("width");
  const h = svg.getAttribute("height");
  svg.setAttribute("viewBox", `0 0 ${parseFloat(w)} ${parseFloat(h)}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  svg.removeAttribute("style");
  return svg.outerHTML;
}

// Nombre que va en la etiqueta: "Producto — Variante"
export const nombreEtiqueta = (producto, variante) =>
  variante ? `${producto.nombre} — ${variante.nombre}` : producto.nombre;

// Lo que se puede etiquetar de un producto: el producto o cada variante
export function itemsEtiquetables(producto) {
  if (producto.tiene_variantes)
    return (producto.variantes || []).map((v) => ({
      clave: v.nombre,
      nombre: nombreEtiqueta(producto, v),
      variante: v.nombre,
      codigo: v.codigo_barras || "",
    }));
  return [{ clave: "", nombre: producto.nombre, variante: null, codigo: producto.codigo_barras || "" }];
}

const ESTILO = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  @page { size: ${ETIQUETA_ANCHO_MM}mm ${ETIQUETA_ALTO_MM}mm; margin: 0; }
  html, body { width: ${ETIQUETA_ANCHO_MM}mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .etiqueta {
    width: ${ETIQUETA_ANCHO_MM}mm; height: ${ETIQUETA_ALTO_MM}mm; overflow: hidden;
    padding: 1.5mm 2.5mm; display: flex; flex-direction: column; align-items: center;
    page-break-after: always; break-after: page;
  }
  .etiqueta:last-child { page-break-after: auto; break-after: auto; }
  .nombre {
    width: 100%; text-align: center; font-weight: bold; font-size: 8.5pt; line-height: 1.15;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    word-break: break-word; flex-shrink: 0;
  }
  .codigo { flex: 1; width: 100%; min-height: 0; display: flex; align-items: center; justify-content: center; margin-top: 1mm; }
  .codigo svg { width: 100%; height: 100%; }
`;

// HTML de una etiqueta (también se usa para la vista previa)
export function htmlEtiqueta(nombre, codigo) {
  return `<div class="etiqueta"><div class="nombre">${escapar(nombre)}</div><div class="codigo">${svgCodigo(codigo)}</div></div>`;
}

export const estiloEtiquetas = ESTILO;

// Imprime las etiquetas: lista de { nombre, codigo, cantidad }
export function imprimirEtiquetas(lista) {
  const svgs = new Map(); // un SVG por código, repetido en cada copia
  const paginas = [];
  for (const it of lista) {
    const n = Math.max(0, Math.floor(Number(it.cantidad) || 0));
    if (!n || !it.codigo) continue;
    if (!svgs.has(it.codigo)) svgs.set(it.codigo, htmlEtiqueta(it.nombre, it.codigo));
    for (let i = 0; i < n; i++) paginas.push(svgs.get(it.codigo));
  }
  if (!paginas.length) return 0;

  const iframe = document.createElement("iframe");
  Object.assign(iframe.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Etiquetas</title><style>${ESTILO}</style></head><body>${paginas.join("")}</body></html>`);
  doc.close();
  // Se quita recién al terminar de imprimir (en el celular o la tablet el
  // cuadro de impresión no frena la página); por las dudas, al minuto igual
  let quitado = false;
  const quitar = () => {
    if (quitado) return;
    quitado = true;
    iframe.remove();
  };
  iframe.contentWindow.addEventListener("afterprint", () => setTimeout(quitar, 500));
  setTimeout(() => {
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
    setTimeout(quitar, 60000);
  }, 300);
  return paginas.length;
}
