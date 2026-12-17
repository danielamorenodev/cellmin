"""Descuentos y recargos por medio de pago, aplicados al cobrar.

Cada medio (efectivo, transferencia, débito, dólares) tiene un % sobre el
precio de lista: negativo es descuento, positivo es recargo. El crédito usa
el recargo del plan de cuotas de la tarjeta. En un pago mixto, cada medio
aplica su % solo sobre la parte de la lista que cubre: lo que se cobra con
un medio "cubre" (monto / factor) del precio de lista.

Los productos marcados "no aplica descuento por medio de pago" no llevan
descuento (sí recargos): en una venta con productos de los dos tipos, el
descuento de cada medio se aplica en proporción a la parte que sí aplica.

El descuento en efectivo es opcional: se aplica solo si quien cobra marca
"Aplicar descuento" en ese pago (los demás descuentos y los recargos se
aplican siempre).

Cuando hay un ajuste, lo cobrado en pesos se redondea (por ejemplo, a los
$10 más cercanos). Por eso al cobrar se acepta una diferencia de hasta medio
redondeo con lo que se esperaba."""
import math

from app.utils.pagos import USD, CAMBIO, redondear

DOC_ID = "ajustes_medios_pago"
MEDIOS_AJUSTE = ("efectivo", "transferencia", "debito", USD)
REDONDEOS = (0, 10, 100, 1000)
REDONDEO_INICIAL = 10
# Medios cuyo descuento se aplica solo si se pide en el pago
DESCUENTO_OPCIONAL = ("efectivo",)


async def config_cobro(db) -> dict:
    """{"ajustes": {medio: %}, "redondeo": 0 | 10 | 100 | 1000}"""
    doc = await db.configuracion.find_one({"_id": DOC_ID}) or {}
    redondeo = doc.get("redondeo", REDONDEO_INICIAL)
    return {
        "ajustes": {m: float(doc.get(m, 0) or 0) for m in MEDIOS_AJUSTE},
        "redondeo": int(redondeo) if redondeo in REDONDEOS else REDONDEO_INICIAL,
    }


def factor_medio(metodo: str, ajustes: dict, recargo_plan: float = 0.0, fraccion_descuento: float = 1.0,
                 aplicar_descuento: bool = False):
    """(factor, % aplicado) de un medio sobre el precio de lista.
    "aplicar_descuento": si se pidió el descuento opcional (efectivo)."""
    if metodo == "credito":
        pct = float(recargo_plan or 0)
    else:
        pct = float(ajustes.get(metodo, 0) or 0)
        if pct < 0 and metodo in DESCUENTO_OPCIONAL and not aplicar_descuento:
            pct = 0.0
        if pct < 0:
            pct *= fraccion_descuento
    return 1 + pct / 100, round(pct, 4)


def redondear_cobro(monto: float, redondeo: int, metodo: str, pct: float) -> float:
    """Lo que se cobra con un medio: redondeado solo si hubo ajuste y es en pesos."""
    if not pct or metodo == USD or not redondeo:
        return redondear(monto)
    return float(math.floor(monto / redondeo + 0.5) * redondeo)


def tolerancia(redondeo: int, metodo: str, pct: float) -> float:
    """Diferencia aceptada (en pesos cobrados) por el redondeo."""
    if not pct or metodo == USD or not redondeo:
        return 0.01
    return redondeo / 2 + 0.01


def fraccion_con_descuento(items: list) -> float:
    """Parte de la lista (0 a 1) que lleva descuento por medio de pago."""
    total = sum(i.get("subtotal", 0) for i in items)
    if total <= 0:
        return 1.0
    return sum(i.get("subtotal", 0) for i in items if not i.get("sin_descuento")) / total


def resumen_pagos_orden(r: dict):
    """(pagado, ajuste) de una orden: lo cobrado (sin el recargo de la tarjeta)
    y el descuento (negativo) o recargo por medio de pago. Total + ajuste -
    pagado = saldo."""
    pagos = r.get("pagos") or []
    pagado = sum(p.get("monto", 0) for p in pagos)
    ajuste = sum(p.get("ajuste", 0) for p in pagos if p.get("metodo") != "credito")
    return redondear(pagado), redondear(ajuste)


def precio_pagado_unitario(sale, item) -> float:
    """Lo que pagó el cliente por unidad. Los recargos (medio de pago y
    tarjeta) se reparten entre todos los productos en proporción; el
    descuento por medio de pago, solo entre los que lo llevaron (no entre los
    marcados "sin descuento")."""
    if not item.get("cantidad"):
        return 0
    items = sale.get("items", [])
    suma = sum(i.get("subtotal", 0) for i in items)
    if suma <= 0:
        return 0
    descuento = sale.get("descuento", 0) or 0
    recargos = sale.get("total", 0) - (suma - descuento)
    con_descuento = sum(i.get("subtotal", 0) for i in items if not i.get("sin_descuento"))
    sub = item.get("subtotal", 0)
    pagado = sub + recargos * sub / suma
    if descuento and con_descuento > 0 and not item.get("sin_descuento"):
        pagado -= descuento * sub / con_descuento
    return pagado / item["cantidad"]


def cobrado_por_medio(v: dict) -> dict:
    """{medio: lo cobrado} de una venta (el vuelto en pesos sale de lo
    cobrado en dólares o, si no hubo, en efectivo). Suma el total."""
    pagos = v.get("pagos") or []
    if not pagos:
        metodo = (v.get("metodo_pago") or "efectivo").split(" (")[0]
        return {("mixto" if "+" in metodo else metodo): v.get("total", 0)}
    res = {}
    for p in pagos:
        # Lo entregado en un cambio ya se contó en la venta original (y su
        # devolución por cambio no resta por medio): no suma acá
        if p["metodo"] == CAMBIO:
            continue
        res[p["metodo"]] = res.get(p["metodo"], 0) + (p.get("monto", 0) or 0)
    vuelto = v.get("vuelto", 0) or 0
    if vuelto:
        medio = USD if USD in res else "efectivo"
        res[medio] = res.get(medio, 0) - vuelto
    return res
