// Descuentos y recargos por medio de pago al cobrar: el mismo cálculo que el
// servidor (backend/app/utils/cobro.py y calcular_cobro en sales.py).
//
// Cada medio aplica su % (Configuración → Medios de pago) o, en crédito, el
// recargo del plan, sobre la parte del precio de lista que cubre. Lo que se
// cobra con un medio cubre (monto / factor) de la lista. Con ajuste, lo
// cobrado en pesos se redondea; por eso se acepta medio redondeo de diferencia.
//
// El descuento en efectivo es opcional: se aplica solo si el pago lo pide
// ("aplicar_descuento", la casilla «Aplicar descuento»).
import { useEffect, useState } from "react";
import { preciosService } from "../services/precios.service";

export const MEDIOS_AJUSTE = ["efectivo", "transferencia", "debito", "usd"];
export const REDONDEOS = [0, 10, 100, 1000];
const CONFIG_INICIAL = { ajustes: { efectivo: 0, transferencia: 0, debito: 0, usd: 0 }, redondeo: 10, cargado: false };

export const redondear = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// Medios cuyo descuento se aplica solo si se pide en el pago
export const DESCUENTO_OPCIONAL = ["efectivo"];

// ¿Este medio tiene un descuento que hay que pedir? (para mostrar la casilla)
export const descuentoOpcional = (metodo, ajustes) =>
  DESCUENTO_OPCIONAL.includes(metodo) && (Number(ajustes?.[metodo]) || 0) < 0;

// { f, pct } de un medio sobre el precio de lista
export function factorMedio(metodo, ajustes, recargoPlan = 0, fraccion = 1, aplicarDescuento = false) {
  let pct;
  if (metodo === "credito") pct = Number(recargoPlan) || 0;
  else {
    pct = Number(ajustes?.[metodo]) || 0;
    if (pct < 0 && DESCUENTO_OPCIONAL.includes(metodo) && !aplicarDescuento) pct = 0;
    if (pct < 0) pct *= fraccion;
  }
  pct = Math.round(pct * 10000) / 10000;
  return { f: 1 + pct / 100, pct };
}

export function redondearCobro(monto, redondeo, metodo, pct) {
  if (!pct || metodo === "usd" || !redondeo) return redondear(monto);
  return Math.floor(monto / redondeo + 0.5) * redondeo;
}

export function tolerancia(redondeo, metodo, pct) {
  if (!pct || metodo === "usd" || !redondeo) return 0.01;
  return redondeo / 2 + 0.01;
}

// % de recargo del plan de crédito elegido
export function recargoPlan(pago, tarjetas) {
  if (pago?.metodo !== "credito" || !pago.tarjeta_id) return 0;
  const t = tarjetas.find((x) => x.id === pago.tarjeta_id);
  return t?.planes.find((p) => p.cuotas === Number(pago.cuotas || 1))?.recargo || 0;
}

// Parte de la lista (0 a 1) que lleva descuento: los productos marcados
// "no aplica descuento por medio de pago" no lo llevan
export function fraccionConDescuento(items) {
  const total = items.reduce((s, i) => s + (i.subtotal || 0), 0);
  if (total <= 0) return 1;
  return items.filter((i) => !i.sin_descuento).reduce((s, i) => s + (i.subtotal || 0), 0) / total;
}

// "−10 %" / "+15 %" / ""
export const textoPct = (pct) => {
  const n = Number(pct) || 0;
  if (!n) return "";
  return `${n < 0 ? "−" : "+"}${Math.abs(Math.round(n * 100) / 100).toLocaleString("es-AR")} %`;
};

// Configuración de descuentos (una sola consulta por sesión de la pantalla)
let cache = null;
let pedido = null;
export function invalidarConfigCobro() {
  cache = null;
  pedido = null;
}
export function useConfigCobro() {
  const [cfg, setCfg] = useState(cache || CONFIG_INICIAL);
  useEffect(() => {
    if (cache) return;
    pedido ||= preciosService.getAjustes().then((a) => {
      cache = {
        ajustes: { efectivo: a.efectivo, transferencia: a.transferencia, debito: a.debito, usd: a.usd },
        redondeo: a.redondeo,
        cargado: true,
      };
      return cache;
    });
    let vivo = true;
    pedido.then((c) => vivo && setCfg(c)).catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);
  return cfg;
}

// Lo que se cobra con un solo medio que cubre toda la lista (en pesos)
export function cobroSimple(lista, metodo, { ajustes, redondeo }, recargo = 0, fraccion = 1, aplicarDescuento = false) {
  const { f, pct } = factorMedio(metodo, ajustes, recargo, fraccion, aplicarDescuento);
  const bruto = lista * f;
  return { f, pct, cobrado: metodo === "usd" ? redondear(bruto) : redondearCobro(bruto, redondeo, metodo, pct) };
}

// Pago mixto: cada pago trae lo que se cobra con ese medio (pesos; en "usd",
// pesos ya convertidos en "pesos"). Devuelve cuánto cubre cada uno, si falta
// o sobra (en precio de lista) y el vuelto (con dólares).
export function calcularMixto(lista, pagos, { ajustes, redondeo }, tarjetas, fraccion = 1) {
  const filas = pagos.map((p) => {
    const { f, pct } = factorMedio(p.metodo, ajustes, recargoPlan(p, tarjetas), fraccion, p.aplicar_descuento);
    return { ...p, f, pct, base: (p.pesos || 0) / f };
  });
  const enPesos = filas.filter((x) => x.metodo !== "usd");
  const dolares = filas.find((x) => x.metodo === "usd");
  const margen = enPesos.length ? Math.max(...enPesos.map((x) => tolerancia(redondeo, x.metodo, x.pct) / x.f)) : 0.01;
  const cubierto = filas.reduce((s, x) => s + x.base, 0);
  const falta = lista - cubierto;
  let vuelto = 0;
  let estado = "ok";
  if (falta > margen) estado = "falta";
  else if (falta < -margen) {
    const exceso = -falta;
    if (!dolares || exceso > dolares.base + 0.01) estado = "sobra";
    else vuelto = redondear(exceso * dolares.f);
  }
  const total = redondear(filas.reduce((s, x) => s + (x.pesos || 0), 0) - vuelto);
  return { filas, falta, estado, vuelto, total, margen };
}

// Lo que tiene que cobrar un medio para cubrir "base" de lista
export function montoParaCubrir(base, metodo, { ajustes, redondeo }, recargo = 0, fraccion = 1, aplicarDescuento = false) {
  const { f, pct } = factorMedio(metodo, ajustes, recargo, fraccion, aplicarDescuento);
  if (base <= 0) return 0;
  return metodo === "usd" ? redondear(base * f) : redondearCobro(base * f, redondeo, metodo, pct);
}

const NOMBRES = { efectivo: "Efectivo", transferencia: "Transferencia", debito: "Débito", credito: "Crédito", usd: "Dólares" };
export const nombreMedio = (m) => NOMBRES[m] || m;

// Un cobro de una orden de reparación (seña o saldo), como el servidor:
// "pesos" es lo que se cobra con ese medio (en dólares, ya convertido).
// Devuelve cuánto cubre del saldo, el vuelto (dólares), si se pasa del
// saldo y cuánto habría que cobrar con ese medio para saldarla.
export function cobroOrden(saldo, pago, pesos, cfg, tarjetas) {
  const recargo = recargoPlan(pago, tarjetas);
  const { f, pct } = factorMedio(pago.metodo, cfg.ajustes, recargo, 1, pago.aplicar_descuento);
  const paraSaldar = montoParaCubrir(saldo, pago.metodo, cfg, recargo, 1, pago.aplicar_descuento);
  let base = pesos / f;
  let vuelto = 0;
  let excede = false;
  if (pago.metodo === "usd") {
    if (base > saldo - 0.01) {
      base = saldo;
      const cobrado = redondear(saldo * f);
      vuelto = pesos > cobrado + 0.01 ? redondear(pesos - cobrado) : 0;
    }
  } else {
    const margen = tolerancia(cfg.redondeo, pago.metodo, pct) / f;
    if (base > saldo + margen) excede = true;
    else if (saldo - base <= margen) base = saldo;
  }
  return { f, pct, base: redondear(base), vuelto, excede, paraSaldar };
}

// Orden de reparación: lo cobrado (sin el recargo de la tarjeta) y el
// descuento (negativo) o recargo por medio de pago. Total + ajuste − pagado = saldo.
export function resumenPagosOrden(r) {
  const pagos = r?.pagos || [];
  const pagado = redondear(pagos.reduce((s, p) => s + (p.monto || 0), 0));
  const ajuste = redondear(pagos.filter((p) => p.metodo !== "credito").reduce((s, p) => s + (p.ajuste || 0), 0));
  return { pagado, ajuste };
}
