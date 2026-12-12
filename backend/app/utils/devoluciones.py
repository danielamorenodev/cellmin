"""Devoluciones de ventas: por qué medios se devuelve el dinero.

Por defecto, por los mismos medios con que pagó el cliente, en proporción a lo
que pagó con cada uno (descontando lo ya devuelto antes por cada medio). Se
puede devolver por otros medios: lo único que se exige es que la suma dé el
monto a devolver. Los dólares se devuelven en dólares, a la cotización de la
venta."""
from fastapi import HTTPException
from app.utils.pagos import USD, SALDO, CAMBIO, pagos_de_venta, redondear

# "saldo": se devuelve como saldo a favor del cliente (no sale de la caja)
METODOS_DEVOLUCION = ("efectivo", "transferencia", "debito", "credito", USD, SALDO)
NOMBRES = {"efectivo": "efectivo", "transferencia": "transferencia", "debito": "débito",
           "credito": "crédito", USD: "dólares", SALDO: "saldo a favor"}
# Lo pagado con lo entregado en un cambio se devuelve, por defecto, en efectivo
EQUIVALE = {CAMBIO: "efectivo"}


def pagos_de_devolucion(d: dict) -> list:
    """Medios de una devolución (las viejas tenían un solo 'metodo')."""
    if d.get("pagos"):
        return d["pagos"]
    return [{"metodo": d.get("metodo", "efectivo"), "monto": d.get("monto", 0)}]


def cotizacion_de_venta(sale: dict):
    """Dólar con que se cobró la venta (None si no se cobró en dólares)."""
    for p in pagos_de_venta(sale):
        if p.get("metodo") == USD and p.get("cotizacion"):
            return p["cotizacion"]
    return sale.get("cotizacion_usd")


def disponible_por_metodo(sale: dict) -> dict:
    """Lo que el cliente pagó por cada medio y todavía no se le devolvió.
    {metodo: {"monto": pesos, "usd": dólares (solo usd)}}. El vuelto en pesos
    se descuenta primero del efectivo y después de los dólares."""
    disp = {}
    for p in pagos_de_venta(sale):
        fila = disp.setdefault(EQUIVALE.get(p["metodo"], p["metodo"]), {"monto": 0.0, "usd": 0.0})
        fila["monto"] += p.get("monto", 0) or 0
        fila["usd"] += p.get("usd", 0) or 0
    vuelto = sale.get("vuelto", 0) or 0
    for metodo in ("efectivo", USD):
        if vuelto <= 0 or metodo not in disp:
            continue
        fila = disp[metodo]
        sale_de_aca = min(vuelto, fila["monto"])
        if metodo == USD and fila["monto"] > 0:
            fila["usd"] -= fila["usd"] * sale_de_aca / fila["monto"]
        fila["monto"] -= sale_de_aca
        vuelto -= sale_de_aca
    for d in sale.get("devoluciones", []):
        for p in pagos_de_devolucion(d):
            fila = disp.setdefault(EQUIVALE.get(p["metodo"], p["metodo"]), {"monto": 0.0, "usd": 0.0})
            fila["monto"] -= p.get("monto", 0) or 0
            fila["usd"] -= p.get("usd", 0) or 0
    resultado = {}
    for metodo, fila in disp.items():
        if fila["monto"] > 0.005:
            resultado[metodo] = {"monto": redondear(fila["monto"])}
            if metodo == USD:
                resultado[metodo]["usd"] = redondear(max(fila["usd"], 0))
    return resultado


def reparto_sugerido(sale: dict, monto: float) -> list:
    """El monto repartido entre los medios con que pagó, en proporción a lo
    que queda de cada uno. Lista de {metodo, monto(pesos), usd?}."""
    if monto <= 0:
        return []
    disp = disponible_por_metodo(sale)
    total = sum(f["monto"] for f in disp.values())
    if total <= 0:
        return [{"metodo": "efectivo", "monto": redondear(monto)}]
    cot = cotizacion_de_venta(sale)
    pagos, asignado = [], 0.0
    metodos = list(disp)
    for i, metodo in enumerate(metodos):
        if i == len(metodos) - 1:
            parte = redondear(monto - asignado)
        else:
            parte = redondear(monto * disp[metodo]["monto"] / total)
        asignado += parte
        if parte <= 0:
            continue
        pago = {"metodo": metodo, "monto": parte}
        if metodo == USD:
            pago["usd"] = redondear(parte / cot) if cot else 0
            pago["cotizacion"] = cot
        pagos.append(pago)
    return pagos


def armar_pagos(entrada: list, monto: float, cotizacion) -> list:
    """Valida los medios elegidos (en usd el monto viene en dólares) y los
    devuelve en pesos. La suma tiene que dar el monto a devolver."""
    vistos, pagos = set(), []
    for p in entrada:
        if p.metodo not in METODOS_DEVOLUCION:
            raise HTTPException(status_code=400, detail=f"Medio de devolución inválido: {p.metodo}")
        if p.metodo in vistos:
            raise HTTPException(status_code=400, detail=f"El medio «{NOMBRES[p.metodo]}» está cargado dos veces")
        vistos.add(p.metodo)
        if p.monto < 0:
            raise HTTPException(status_code=400, detail="Los montos no pueden ser negativos")
        if p.monto <= 0:
            continue
        if p.metodo == USD:
            if not cotizacion:
                raise HTTPException(status_code=400, detail="Para devolver en dólares tiene que estar cargado el valor del dólar")
            usd = redondear(p.monto)
            pagos.append({"metodo": USD, "monto": redondear(usd * cotizacion), "usd": usd, "cotizacion": cotizacion})
        else:
            pagos.append({"metodo": p.metodo, "monto": redondear(p.monto)})
    suma = redondear(sum(p["monto"] for p in pagos))
    # Los dólares van con centavos: su equivalente en pesos puede no dar exacto
    tolerancia = 0.01 + (cotizacion * 0.005 if any(p["metodo"] == USD for p in pagos) and cotizacion else 0)
    if abs(suma - monto) > tolerancia:
        diferencia = redondear(monto - suma)
        que = f"faltan {_pesos(diferencia)}" if diferencia > 0 else f"sobran {_pesos(-diferencia)}"
        raise HTTPException(
            status_code=400,
            detail=f"Lo repartido entre los medios no da el monto a devolver ({que}).",
        )
    # Ajuste de centavos: los pesos de los dólares absorben la diferencia
    usd = next((p for p in pagos if p["metodo"] == USD), None)
    if usd:
        usd["monto"] = redondear(monto - sum(p["monto"] for p in pagos if p is not usd))
    return pagos


def _pesos(n: float) -> str:
    return "$ " + f"{n:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def texto_pagos(pagos: list) -> str:
    """"$ 30.000,00 en efectivo + US$ 20,00 en dólares"."""
    partes = []
    for p in pagos:
        if p["metodo"] == USD:
            partes.append(f"US{_pesos(p.get('usd', 0))} en dólares")
        else:
            partes.append(f"{_pesos(p['monto'])} en {NOMBRES.get(p['metodo'], p['metodo'])}")
    return " + ".join(partes) or "$ 0,00"
