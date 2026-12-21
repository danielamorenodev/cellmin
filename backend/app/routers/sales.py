from fastapi import APIRouter, HTTPException, Depends
from app.database import get_db
from app.models.sale import SaleCreate, DevolucionCreate, CambioCreate, PagoVenta
from app.models.repair import EnvioEmail
from app.utils.envio_comprobantes import preparar_destino, enviar_ticket
from app.utils.auth import get_current_user
from app.utils.permissions import check_permission
from bson import ObjectId
from datetime import datetime
from app.utils.logger import registrar_auditoria
from app.utils import imei as imei_util
from app.utils.stock import stock_en, aplicar_delta, descontar_varios
import re
from app.utils.cajas import caja_para_vender, exigir_dueno_o_admin, rango_periodo
from app.utils.efectivo import exigir_efectivo, exigir_dolares
from app.utils.devoluciones import METODOS_DEVOLUCION, reparto_sugerido, armar_pagos, cotizacion_de_venta, texto_pagos
from app.utils.cotizacion import cotizacion_venta
from app.utils.idempotencia import resultado_previo, reclamar_clave, guardar_resultado, liberar_clave
from app.utils.tarjetas import datos_tarjeta, texto_tarjeta
from app.utils.cobro import config_cobro, factor_medio, redondear_cobro, tolerancia, fraccion_con_descuento, precio_pagado_unitario
from app.utils.personal import persona, ROLES_VENDEDOR
from app.utils.saldos import saldo_de, acreditar, debitar, COLECCION as COLECCION_SALDOS
from app.utils.pagos import (
    SALDO,
    CAMBIO,
    formato_monto,
    validar_medios_unicos,
    METODOS_VALIDOS,
    USD,
    cotizacion_para_cobro,
    formato_usd,
    movimiento_vuelto,
    pagos_de_venta,
)

router = APIRouter()

async def get_next_number(db, collection: str, prefix: str) -> str:
    counter = await db.contadores.find_one_and_update(
        {"_id": collection},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=True
    )
    return f"{prefix}{str(counter['seq']).zfill(4)}"

LIMITE_LISTADO = 1000


@router.get("/")
async def get_sales(
    desde: str = None,
    hasta: str = None,
    q: str = None,
    limite: int = LIMITE_LISTADO,
    current_user: dict = Depends(get_current_user),
):
    """Ventas, de la más nueva a la más vieja. Sin filtros trae las últimas
    LIMITE_LISTADO; con fechas (AAAA-MM-DD, horario de acá) o con un número de
    venta / IMEI en q, busca en todas."""
    check_permission(current_user["role"], "ventas:read")
    db = get_db()
    filtro = {}
    if desde or hasta:
        inicio, fin = rango_periodo(None, desde, hasta)
        filtro["fecha"] = {"$gte": inicio, "$lte": fin}
    texto = (q or "").strip()
    if texto:
        opciones = [{"numero_venta": {"$regex": re.escape(texto), "$options": "i"}}]
        digitos = imei_util.normalizar(texto)
        if len(digitos) >= 4:
            opciones.append({"items.imeis": {"$regex": re.escape(digitos)}})
        filtro["$or"] = opciones
    limite = max(1, min(limite, 10000))
    sales = await db.ventas.find(filtro).sort("fecha", -1).limit(limite).to_list(None)
    return [{**s, "_id": str(s["_id"])} for s in sales]

@router.get("/{sale_id}")
async def get_sale(sale_id: str, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "ventas:read")
    db = get_db()
    if not ObjectId.is_valid(sale_id):
        raise HTTPException(status_code=404, detail="Venta no encontrada")
    sale = await db.ventas.find_one({"_id": ObjectId(sale_id)})
    if not sale:
        raise HTTPException(status_code=404, detail="Venta no encontrada")
    return {**sale, "_id": str(sale["_id"])}



def redondear(valor: float) -> float:
    return round(valor + 1e-9, 2)


NOMBRE_PREVIO = {SALDO: "saldo a favor", CAMBIO: "cambio"}


def _texto_pago(p) -> str:
    """'efectivo: $ 1.000,00', 'usd: US$ 10,00', 'saldo a favor: $ 500,00'."""
    if p["metodo"] == USD:
        return f"usd: {formato_usd(p['usd'])}"
    tarjeta = texto_tarjeta(p)
    nombre = NOMBRE_PREVIO.get(p["metodo"], p["metodo"])
    return f"{nombre}{' (' + tarjeta + ')' if tarjeta else ''}: {formato_monto(p['monto'])}"


async def calcular_cobro(db, sale, items_finales, previos=None):
    """Total y pagos de una venta. Cada medio aplica su % (Medios de pago) o,
    en crédito, el recargo del plan, sobre la parte del precio de lista que
    cubre. Con un solo medio cubre toda la lista y el servidor calcula el
    monto; en un pago mixto cada monto es lo que se cobra con ese medio (en
    dólares, los dólares recibidos) y la suma tiene que cubrir la lista
    (con dólares puede sobrar: es el vuelto, en pesos).

    "previos": pagos que no son dinero y ya cubren parte de la lista (saldo
    a favor, lo entregado en un cambio): {metodo, monto, base}. Los medios
    cubren solo lo que queda."""
    subtotal = redondear(sum(i["subtotal"] for i in items_finales))
    previos = previos or []
    objetivo = redondear(subtotal - sum(p["base"] for p in previos))
    if objetivo < -0.01:
        raise HTTPException(status_code=400, detail="Lo aplicado supera el total de la venta")
    pagos_previos = [{
        "metodo": p["metodo"], "monto": redondear(p["monto"]), "base": redondear(p["base"]),
        "ajuste_pct": 0, "ajuste": redondear(p["monto"] - p["base"]),
    } for p in previos]
    if objetivo <= 0.005:
        # Lo previo cubre todo: no hay nada que cobrar
        total = redondear(sum(p["monto"] for p in pagos_previos))
        descuento = redondear(sum(-p["ajuste"] for p in pagos_previos if p["ajuste"] < 0))
        interes = redondear(sum(p["ajuste"] for p in pagos_previos if p["ajuste"] > 0))
        metodo_pago = (pagos_previos[0]["metodo"] if len(pagos_previos) == 1
                       else " + ".join(_texto_pago(p) for p in pagos_previos))
        return subtotal, descuento, interes, total, metodo_pago, pagos_previos, 0.0, None
    cfg = await config_cobro(db)
    redondeo, ajustes = cfg["redondeo"], cfg["ajustes"]
    fraccion = fraccion_con_descuento(items_finales)

    entradas = sale.pagos
    if not entradas:
        if sale.metodo_pago == USD:
            raise HTTPException(status_code=400, detail="Indicá cuántos dólares se recibieron")
        entradas = [PagoVenta(metodo=sale.metodo_pago, monto=0)]
    for e in entradas:
        if e.metodo not in METODOS_VALIDOS:
            raise HTTPException(status_code=400, detail=f"Medio de pago inválido: {e.metodo}")
    validar_medios_unicos([e.metodo for e in entradas])
    cotizacion = await cotizacion_para_cobro(db) if any(e.metodo == USD for e in entradas) else None

    filas = []
    for e in entradas:
        tarjeta = await datos_tarjeta(db, e.metodo, e.tarjeta_id, e.cuotas, 0)
        f, pct = factor_medio(e.metodo, ajustes, tarjeta.get("recargo_pct", 0), fraccion, e.aplicar_descuento)
        filas.append({"metodo": e.metodo, "entrada": e.monto, "tarjeta": tarjeta, "f": f, "pct": pct})

    vuelto = 0.0
    if len(filas) == 1:
        fila = filas[0]
        fila["base"] = objetivo
        if fila["metodo"] == USD:
            if fila["entrada"] <= 0:
                raise HTTPException(status_code=400, detail="Indicá cuántos dólares se recibieron")
            fila["usd"] = redondear(fila["entrada"])
            fila["monto"] = redondear(fila["usd"] * cotizacion)
            fila["cobrado"] = redondear(objetivo * fila["f"])
            if fila["monto"] < fila["cobrado"] - 0.01:
                raise HTTPException(
                    status_code=400,
                    detail=f"Lo recibido ({formato_monto(fila['monto'])}) no alcanza para cubrir el total ({formato_monto(fila['cobrado'])})",
                )
            vuelto = redondear(fila["monto"] - fila["cobrado"]) if fila["monto"] > fila["cobrado"] + 0.01 else 0.0
        else:
            fila["cobrado"] = fila["monto"] = redondear_cobro(objetivo * fila["f"], redondeo, fila["metodo"], fila["pct"])
    else:
        if any(f["entrada"] <= 0 for f in filas):
            raise HTTPException(status_code=400, detail="Cada medio de pago debe tener un monto mayor a 0")
        for fila in filas:
            if fila["metodo"] == USD:
                fila["usd"] = redondear(fila["entrada"])
                fila["monto"] = redondear(fila["usd"] * cotizacion)
            else:
                fila["monto"] = redondear(fila["entrada"])
            fila["base"] = fila["monto"] / fila["f"]
        en_pesos = [f for f in filas if f["metodo"] != USD]
        dolares = next((f for f in filas if f["metodo"] == USD), None)
        # Diferencia aceptada por el redondeo, en precio de lista
        margen = max(tolerancia(redondeo, f["metodo"], f["pct"]) / f["f"] for f in en_pesos)
        falta = objetivo - sum(f["base"] for f in filas)
        if falta > margen:
            raise HTTPException(
                status_code=400,
                detail=f"Lo cobrado no alcanza: faltan {formato_monto(falta)} del precio de lista ({formato_monto(objetivo)})",
            )
        if falta < -margen:
            exceso = -falta
            if not dolares:
                raise HTTPException(status_code=400, detail="Los montos superan el total a cobrar")
            if exceso > dolares["base"] + 0.01:
                raise HTTPException(
                    status_code=400,
                    detail="El vuelto solo puede salir de lo cobrado en efectivo o en dólares, no de tarjeta ni transferencia.",
                )
            dolares["base"] -= exceso
            vuelto = redondear(exceso * dolares["f"])
        else:
            # Lo que no da justo por el redondeo lo absorbe el último medio en pesos
            en_pesos[-1]["base"] += falta
        for fila in filas:
            fila["cobrado"] = redondear(fila["monto"] - vuelto) if fila is dolares else fila["monto"]

    pagos_venta = list(pagos_previos)
    descuento = redondear(sum(-p["ajuste"] for p in pagos_previos if p["ajuste"] < 0))
    interes = redondear(sum(p["ajuste"] for p in pagos_previos if p["ajuste"] > 0))
    for fila in filas:
        base = redondear(fila["base"])
        ajuste = redondear(fila["cobrado"] - base)
        pv = {"metodo": fila["metodo"], "monto": fila["monto"], "base": base,
              "ajuste_pct": fila["pct"], "ajuste": ajuste}
        if fila["metodo"] == USD:
            pv.update({"usd": fila["usd"], "cotizacion": cotizacion})
        if fila["tarjeta"]:
            pv.update(fila["tarjeta"])
            pv["recargo"] = ajuste if fila["metodo"] == "credito" else 0.0
        if fila["metodo"] != "credito":
            if ajuste < 0:
                descuento += -ajuste
            else:
                interes += ajuste
        pagos_venta.append(pv)
    total = redondear(sum(f["cobrado"] for f in filas) + sum(p["monto"] for p in pagos_previos))

    if len(pagos_venta) > 1:
        metodo_pago = " + ".join(_texto_pago(p) for p in pagos_venta)
    elif pagos_venta[0].get("tarjeta"):
        metodo_pago = f"{pagos_venta[0]['metodo']} ({texto_tarjeta(pagos_venta[0])})"
    else:
        metodo_pago = pagos_venta[0]["metodo"]
    return (subtotal, redondear(descuento), redondear(interes), total, metodo_pago,
            pagos_venta, vuelto, cotizacion)



async def preparar_items(db, items, sucursal) -> list:
    """Los productos de una venta, con precio, costo y nombre tomados de la
    base (nunca del navegador), los IMEI validados y el stock controlado en
    la sucursal ANTES de escribir nada. Lo usan la venta y el cambio."""
    productos = {}
    items_finales = []
    pedidos = {}  # (producto_id, variante) -> cantidad total pedida
    stock_por_clave = {}
    nombre_por_clave = {}
    imeis_de_la_venta = set()

    for item in items:
        if item.cantidad < 1:
            raise HTTPException(status_code=400, detail="La cantidad debe ser al menos 1")
        if not ObjectId.is_valid(item.producto_id):
            raise HTTPException(status_code=404, detail="Producto no encontrado")

        if item.producto_id not in productos:
            productos[item.producto_id] = await db.productos.find_one({"_id": ObjectId(item.producto_id)})
        producto = productos[item.producto_id]
        if not producto:
            raise HTTPException(status_code=404, detail="Producto no encontrado")
        if not producto.get("activo", True):
            raise HTTPException(status_code=400, detail=f"'{producto['nombre']}' está inactivo")

        if item.variante_nombre:
            variante = next(
                (v for v in producto.get("variantes", []) if v["nombre"] == item.variante_nombre),
                None,
            )
            if not variante:
                raise HTTPException(status_code=404, detail=f"Variante '{item.variante_nombre}' no encontrada")
            precio = variante.get("precio_venta", 0)
            costo = variante.get("precio_costo")
            stock = stock_en(variante, sucursal)
            nombre = f"{producto['nombre']} — {item.variante_nombre}"
        else:
            precio = producto.get("precio_venta", 0) or 0
            costo = producto.get("precio_costo")
            stock = stock_en(producto, sucursal)
            nombre = producto["nombre"]

        # Precio cambiado a mano en la venta: pasa a ser el precio de lista de
        # esta venta (los descuentos y recargos del medio de pago van sobre él)
        precio_lista = None
        editado = getattr(item, "precio_editado", None)
        if editado is not None and abs(redondear(editado) - redondear(precio)) > 0.005:
            precio_lista, precio = precio, redondear(editado)

        clave = (item.producto_id, item.variante_nombre)
        pedidos[clave] = pedidos.get(clave, 0) + item.cantidad
        stock_por_clave[clave] = stock
        nombre_por_clave[clave] = nombre

        final = {
            "producto_id": item.producto_id,
            "variante_nombre": item.variante_nombre,
            "nombre_producto": nombre,
            "cantidad": item.cantidad,
            "precio_unitario": precio,
            "subtotal": redondear(precio * item.cantidad),
            # Costo al momento de la venta: la rentabilidad no cambia si después sube el costo
            "precio_costo": costo,
        }
        if precio_lista is not None:
            final["precio_lista"] = precio_lista  # el del producto, antes de cambiarlo
        if producto.get("sin_descuento_medio"):
            final["sin_descuento"] = True  # no lleva descuento por medio de pago

        # Celulares: un IMEI válido y distinto por cada unidad vendida
        if producto.get("pide_imei"):
            imeis = [imei_util.normalizar(x) for x in (item.imeis or []) if imei_util.normalizar(x)]
            if len(imeis) != item.cantidad:
                raise HTTPException(
                    status_code=400,
                    detail=f"Falta el IMEI de '{nombre}': hay que cargar uno por cada unidad ({item.cantidad}).",
                )
            for x in imeis:
                if not imei_util.es_valido(x):
                    raise HTTPException(
                        status_code=400,
                        detail=f"El IMEI {x} de '{nombre}' no es válido. Revisá los 15 números.",
                    )
                if x in imeis_de_la_venta:
                    raise HTTPException(status_code=400, detail=f"El IMEI {x} está cargado dos veces.")
                imeis_de_la_venta.add(x)
            final["imeis"] = imeis

        items_finales.append(final)

    for clave, cantidad in pedidos.items():
        if cantidad > stock_por_clave[clave]:
            raise HTTPException(
                status_code=400,
                detail=f"Stock insuficiente para '{nombre_por_clave[clave]}'. Disponible: {stock_por_clave[clave]}, solicitado: {cantidad}",
            )
    return items_finales


@router.post("/")
async def create_sale(sale: SaleCreate, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "ventas:create")
    db = get_db()

    # Reenvio de una venta que ya se registró: devolver el mismo resultado
    ya_hecha = await resultado_previo(db, sale.clave_idempotencia, "venta")
    if ya_hecha:
        return ya_hecha

    # 1. Validaciones básicas del pedido
    if not sale.items:
        raise HTTPException(status_code=400, detail="La venta no tiene productos")

    # Toda venta se registra en una caja, y esa caja define la sucursal: de ahí
    # sale el stock y ahí entra el dinero. El cajero vende en la caja que abrió
    # él; el vendedor, en la caja abierta de su sucursal.
    caja_cobro = await caja_para_vender(db, current_user, sale.sucursal)
    sucursal = caja_cobro["sucursal"]

    # 2. Precios, nombres e IMEI desde la base (nunca del frontend) y stock
    items_finales = await preparar_items(db, sale.items, sucursal)

    # Saldo a favor del cliente: cubre ese monto del precio de lista
    previos = []
    usar_saldo = redondear(sale.usar_saldo or 0)
    if usar_saldo > 0.005:
        if not sale.cliente_id:
            raise HTTPException(status_code=400, detail="Para usar saldo a favor elegí el cliente")
        disponible = await saldo_de(db, sale.cliente_id)
        if usar_saldo > disponible + 0.005:
            raise HTTPException(status_code=400, detail=f"El cliente tiene {formato_monto(disponible)} de saldo a favor: no alcanza para usar {formato_monto(usar_saldo)}.")
        lista = redondear(sum(i["subtotal"] for i in items_finales))
        if usar_saldo > lista + 0.005:
            raise HTTPException(status_code=400, detail=f"El saldo a usar ({formato_monto(usar_saldo)}) supera el total de la venta ({formato_monto(lista)}).")
        previos.append({"metodo": SALDO, "monto": usar_saldo, "base": usar_saldo})

    # 3. y 4. Totales y pagos, calculados en el servidor: cada medio aplica
    #    su descuento o recargo sobre la parte del precio de lista que cubre
    (subtotal, descuento, interes, total, metodo_pago, pagos_venta,
     vuelto, cotizacion) = await calcular_cobro(db, sale, items_finales, previos)

    # Si los precios cambiaron mientras se armaba la venta, avisar en vez de cobrar otro monto
    if abs(total - sale.total) > 0.01:
        raise HTTPException(
            status_code=409,
            detail=f"El total cambió porque se actualizaron los precios o los descuentos. Total actual: {formato_monto(total)}. Revisá la venta y confirmá de nuevo.",
        )

    # 4c. Vendedor: el elegido o, si no se eligió, quien registra la venta
    vendedor = await persona(db, sale.vendedor_id or current_user["user_id"], ROLES_VENDEDOR, "vendedor")

    # 4d. Ticket por email: el destino se valida antes de registrar la venta
    destino = cliente_email = None
    if sale.enviar_email:
        destino, cliente_email = await preparar_destino(db, sale.cliente_id, sale.email_destino)

    # 5. Registrar la venta (una sola vez por clave: un doble click no duplica)
    previa = await reclamar_clave(db, sale.clave_idempotencia, "venta")
    if previa:
        return previa["resultado"]
    try:
        respuesta = await _registrar_venta(
            db, sale, current_user, items_finales, subtotal, descuento,
            interes, total, metodo_pago, pagos_venta, vuelto, cotizacion, caja_cobro, sucursal, vendedor,
            saldo={"cliente_id": sale.cliente_id, "monto": usar_saldo} if usar_saldo > 0.005 else None,
        )
    except Exception:
        await liberar_clave(db, sale.clave_idempotencia, "venta")
        raise
    if sale.enviar_email:
        # La venta ya quedó registrada: si el email falla, se avisa pero no se deshace
        venta = await db.ventas.find_one({"_id": ObjectId(respuesta["id"])})
        respuesta = {**respuesta, "envio_email": await enviar_ticket(
            db, venta, destino, cliente_email, current_user["user_id"])}
    return respuesta


async def _registrar_venta(db, sale, current_user, items_finales, subtotal, descuento,
                           interes, total, metodo_pago, pagos_venta, vuelto, cotizacion, caja_cobro, sucursal, vendedor,
                           saldo=None, extra=None):
    # Reservar el stock ANTES de registrar nada. El descuento es atómico y
    # condicional: si otra venta se llevó mientras tanto las últimas unidades,
    # esta falla sin dejar el stock en negativo.
    faltante = await descontar_varios(
        db,
        [(i["producto_id"], i["variante_nombre"], i["cantidad"]) for i in items_finales],
        sucursal,
    )
    if faltante:
        nombre = next(
            i["nombre_producto"] for i in items_finales
            if i["producto_id"] == faltante[0] and i["variante_nombre"] == faltante[1]
        )
        raise HTTPException(
            status_code=409,
            detail=f"Stock insuficiente para '{nombre}': otra venta se llevó las últimas unidades. Actualizá y revisá la venta.",
        )

    try:
        return await _guardar_venta(
            db, sale, current_user, items_finales, subtotal, descuento,
            interes, total, metodo_pago, pagos_venta, vuelto, cotizacion, caja_cobro, sucursal, vendedor,
            saldo, extra,
        )
    except Exception:
        # Si algo falla después de reservar, el stock vuelve a su lugar
        for i in items_finales:
            await aplicar_delta(db, i["producto_id"], i["variante_nombre"], sucursal, i["cantidad"])
        raise


async def _guardar_venta(db, sale, current_user, items_finales, subtotal, descuento,
                         interes, total, metodo_pago, pagos_venta, vuelto, cotizacion, caja_cobro, sucursal, vendedor,
                         saldo=None, extra=None):
    numero = await get_next_number(db, "ventas", "V-")
    # Saldo a favor: se descuenta del cliente solo si todavía alcanza (atómico)
    if saldo:
        if await debitar(db, saldo["cliente_id"], saldo["monto"], f"Usado en la venta {numero}", numero, None,
                         current_user["user_id"]) is None:
            raise HTTPException(
                status_code=409,
                detail="El saldo a favor del cliente cambió y ya no alcanza. Revisá la venta y confirmá de nuevo.",
            )
    new_sale = {
        "cliente_id": sale.cliente_id,
        "items": items_finales,
        "subtotal": subtotal,
        # Descuentos y recargos por medio de pago (el detalle, en cada pago)
        "descuento": descuento,
        "interes": interes,
        "total": total,
        "recargo_tarjeta": redondear(sum(p.get("recargo", 0) for p in pagos_venta if p["metodo"] == "credito")),
        "metodo_pago": metodo_pago,
        "pagos": pagos_venta,
        "vuelto": vuelto,
        "cotizacion_usd": cotizacion,
        "sucursal": sucursal,
        "caja_id": str(caja_cobro["_id"]),
        "notas": sale.notas,
        "numero_venta": numero,
        "estado": "completada",
        "usuario_id": current_user["user_id"],
        "vendedor_id": vendedor["id"],
        "vendedor_nombre": vendedor["nombre"],
        "fecha": datetime.utcnow(),
        **(extra or {}),
    }
    try:
        result = await db.ventas.insert_one(new_sale)
    except Exception:
        if saldo:  # la venta no se guardó: el saldo vuelve al cliente
            await acreditar(db, saldo["cliente_id"], saldo["monto"], f"Venta {numero} no registrada", numero, None,
                            current_user["user_id"])
        raise
    if saldo:
        await db[COLECCION_SALDOS].update_one(
            {"referencia": numero, "cliente_id": saldo["cliente_id"], "referencia_id": None},
            {"$set": {"referencia_id": str(result.inserted_id)}},
        )

    # Vuelto en pesos entregado al cobrar en dólares: sale de la caja
    if vuelto > 0 and caja_cobro:
        await db.cajas.update_one(
            {"_id": caja_cobro["_id"]},
            {"$push": {"movimientos": movimiento_vuelto(
                vuelto, f"venta {numero}", str(result.inserted_id), current_user["user_id"]
            )}},
        )

    # 6. Registrar los movimientos de stock (el stock ya se descontó arriba)
    for item in items_finales:
        await db.stock_movimientos.insert_one({
            "producto_id": item["producto_id"],
            "variante_nombre": item["variante_nombre"],
            "tipo": "salida",
            "cantidad": item["cantidad"],
            "sucursal": sucursal,
            "motivo": "venta",
            "referencia_id": str(result.inserted_id),
            "usuario_id": current_user["user_id"],
            "fecha": datetime.utcnow(),
        })

    await registrar_auditoria(
        db=db,
        usuario_id=current_user["user_id"],
        usuario_nombre="",
        rol=current_user["role"],
        accion="crear",
        modulo="ventas",
        descripcion=f"Venta registrada: {numero}" + (
            f". IMEI vendidos: {', '.join(sorted(imeis))}"
            if (imeis := [x for i in items_finales for x in i.get("imeis", [])]) else ""
        ),
    )

    respuesta = {"message": "Venta registrada", "numero_venta": numero, "id": str(result.inserted_id), "total": total, "vuelto": vuelto}
    await guardar_resultado(db, sale.clave_idempotencia, "venta", respuesta)
    return respuesta


@router.post("/{sale_id}/email")
async def email_ticket(sale_id: str, datos: EnvioEmail, current_user: dict = Depends(get_current_user)):
    """Envía (o reenvía) el ticket al email del cliente o al indicado."""
    check_permission(current_user["role"], "ventas:read")
    db = get_db()
    if not ObjectId.is_valid(sale_id):
        raise HTTPException(status_code=404, detail="Venta no encontrada")
    venta = await db.ventas.find_one({"_id": ObjectId(sale_id)})
    if not venta:
        raise HTTPException(status_code=404, detail="Venta no encontrada")
    destino, cliente = await preparar_destino(db, venta.get("cliente_id"), datos.email)
    resultado = await enviar_ticket(db, venta, destino, cliente, current_user["user_id"])
    if not resultado["enviado"]:
        raise HTTPException(status_code=502, detail=resultado["error"])
    return resultado


@router.put("/{sale_id}/cancel")
async def cancel_sale(sale_id: str, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "ventas:cancel")
    db = get_db()
    try:
        oid = ObjectId(sale_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Venta no encontrada")
    sale = await db.ventas.find_one({"_id": oid})
    if not sale:
        raise HTTPException(status_code=404, detail="Venta no encontrada")
    if sale["estado"] == "cancelada":
        raise HTTPException(status_code=400, detail="La venta ya está cancelada")
    if sale.get("devoluciones"):
        raise HTTPException(
            status_code=400,
            detail="Esta venta ya tiene devoluciones o cambios: para devolver el resto, registrá otra devolución.",
        )
    if sale.get("cambio_de"):
        raise HTTPException(
            status_code=400,
            detail=f"Esta venta salió de un cambio de la venta {sale['cambio_de'].get('numero_venta', '')}: "
                   "no se puede cancelar. Si el cliente devuelve lo que se llevó, registrá una devolución.",
        )

    # La devolución del dinero se registra en la caja abierta de la sucursal
    # de la venta. La cancela quien abrió esa caja o un administrador.
    caja = await db.cajas.find_one({"estado": "abierta", "sucursal": sale.get("sucursal")})
    if not caja:
        raise HTTPException(
            status_code=400,
            detail="Para cancelar una venta hace falta que la caja de su sucursal esté abierta, donde se registra la devolución del dinero.",
        )
    exigir_dueno_o_admin(caja, current_user, "cancelar ventas de")

    # Solo se pueden cancelar ventas de la caja abierta: las de cajas ya
    # cerradas quedaron incluidas en un cierre y no se pueden modificar.
    if sale["fecha"] < caja["fecha_apertura"]:
        raise HTTPException(
            status_code=400,
            detail="Esta venta corresponde a una caja anterior (ya cerrada), por eso no se puede cancelar.",
        )

    # El efectivo cobrado se devuelve de la caja: tiene que estar
    efectivo = sum(p["monto"] for p in pagos_de_venta(sale) if p["metodo"] == "efectivo") - (sale.get("vuelto", 0) or 0)
    await exigir_efectivo(db, caja, efectivo, "devolver el efectivo de esta venta")

    # Marcar como cancelada solo si seguía completada (evita doble cancelación simultánea)
    resultado = await db.ventas.update_one(
        {"_id": oid, "estado": "completada"},
        {"$set": {
            "estado": "cancelada",
            "fecha_cancelacion": datetime.utcnow(),
            "cancelada_por": current_user["user_id"],
        }},
    )
    if resultado.modified_count == 0:
        raise HTTPException(status_code=400, detail="La venta ya está cancelada")

    numero = sale.get("numero_venta", "")

    # Devolver stock (producto base o variante) y registrar el movimiento
    for item in sale.get("items", []):
        variante = item.get("variante_nombre")
        await db.stock_movimientos.insert_one({
            "producto_id": item["producto_id"],
            "variante_nombre": variante,
            "tipo": "entrada",
            "cantidad": item["cantidad"],
            "sucursal": sale.get("sucursal", "sucursal_1"),
            "motivo": "cancelacion_venta",
            "referencia_id": sale_id,
            "usuario_id": current_user["user_id"],
            "fecha": datetime.utcnow(),
        })
        await aplicar_delta(db, item["producto_id"], variante, sale.get("sucursal", "sucursal_1"), item["cantidad"])

    # Devolver el dinero por el mismo medio con el que se cobró: lo cobrado
    # en dólares se descuenta del esperado en dólares. Si hubo vuelto en
    # pesos, se revierte (el cliente lo devuelve junto con los dólares).
    egresos = []
    for p in pagos_de_venta(sale):
        if p["monto"] <= 0:
            continue
        if p["metodo"] == SALDO:
            # Lo pagado con saldo a favor vuelve al saldo del cliente
            await acreditar(db, sale.get("cliente_id"), p["monto"], f"Cancelación de la venta {numero}",
                            numero, sale_id, current_user["user_id"])
            continue
        egreso = {
            "tipo": "egreso",
            "monto": p["monto"],
            "motivo": f"Cancelación venta {numero} — {p['metodo']}",
            "metodo_pago": p["metodo"],
            "concepto": "cancelacion_venta",
            "referencia_id": sale_id,
            "notas": f"Cancelación de la venta {numero}",
            "usuario_id": current_user["user_id"],
            "fecha": datetime.utcnow(),
        }
        if p["metodo"] == USD:
            egreso["monto_usd"] = p.get("usd")
        egresos.append(egreso)
    vuelto_entregado = sale.get("vuelto", 0) or 0
    if vuelto_entregado > 0:
        egresos.append({
            "tipo": "ingreso",
            "monto": vuelto_entregado,
            "motivo": f"Cancelación venta {numero} — vuelto devuelto",
            "metodo_pago": "efectivo",
            "concepto": "cancelacion_venta",
            "referencia_id": sale_id,
            "notas": f"Se revierte el vuelto en pesos de la venta {numero}",
            "usuario_id": current_user["user_id"],
            "fecha": datetime.utcnow(),
        })
    if egresos:
        await db.cajas.update_one({"_id": caja["_id"]}, {"$push": {"movimientos": {"$each": egresos}}})

    await registrar_auditoria(
        db=db,
        usuario_id=current_user["user_id"],
        usuario_nombre="",
        rol=current_user["role"],
        accion="cancelar",
        modulo="ventas",
        descripcion=f"Venta cancelada: {numero}. Devuelto: {sale['total']}",
    )

    return {"message": "Venta cancelada", "numero_venta": numero, "total_devuelto": sale["total"]}


# ── Devoluciones ─────────────────────────────────────────────────────────
# Para ventas de cualquier fecha (también las de cajas ya cerradas, que no se
# pueden cancelar). La venta original no cambia: se le anota la devolución.
# El dinero sale de la caja abierta HOY en la sucursal de la venta; cada
# producto vuelve o no al stock (si vino fallado).

def devuelto_por_item(sale) -> list:
    """Unidades ya devueltas de cada producto de la venta (por posición)."""
    devueltas = [0] * len(sale.get("items", []))
    for d in sale.get("devoluciones", []):
        for it in d.get("items", []):
            if 0 <= it["indice"] < len(devueltas):
                devueltas[it["indice"]] += it["cantidad"]
    return devueltas


def elegir_devueltos(sale: dict, items) -> tuple[list, float]:
    """Productos de la venta que el cliente entrega (en una devolución o en
    un cambio): valida cantidades e IMEI y calcula lo que pagó por ellos."""
    items_venta = sale.get("items", [])
    devueltas = devuelto_por_item(sale)
    elegidos, monto_calculado, vistos = [], 0.0, set()
    for it in items:
        if it.cantidad <= 0:
            continue
        if not 0 <= it.indice < len(items_venta) or it.indice in vistos:
            raise HTTPException(status_code=400, detail="Producto de la venta inválido")
        vistos.add(it.indice)
        original = items_venta[it.indice]
        quedan = original["cantidad"] - devueltas[it.indice]
        if it.cantidad > quedan:
            raise HTTPException(
                status_code=400,
                detail=f"De «{original['nombre_producto']}» se pueden devolver como máximo {quedan} unidad(es).",
            )
        imeis = []
        if original.get("imeis"):
            ya = {x for d in sale.get("devoluciones", []) for i in d.get("items", []) if i["indice"] == it.indice for x in i.get("imeis", [])}
            imeis = [imei_util.normalizar(x) for x in (it.imeis or [])]
            if len(imeis) != it.cantidad or len(set(imeis)) != len(imeis) or any(x not in original["imeis"] or x in ya for x in imeis):
                raise HTTPException(
                    status_code=400,
                    detail=f"Elegí qué IMEI de «{original['nombre_producto']}» se devuelven (uno por unidad).",
                )
        monto_calculado += precio_pagado_unitario(sale, original) * it.cantidad
        elegidos.append({
            "indice": it.indice,
            "producto_id": original["producto_id"],
            "variante_nombre": original.get("variante_nombre"),
            "nombre_producto": original["nombre_producto"],
            "cantidad": it.cantidad,
            "vuelve_stock": it.vuelve_stock,
            "imeis": imeis,
            "precio_costo": original.get("precio_costo"),
        })
    if not elegidos:
        raise HTTPException(status_code=400, detail="Elegí al menos un producto que entrega el cliente")

    return elegidos, round(monto_calculado, 2)


@router.post("/{sale_id}/devolucion")
async def registrar_devolucion(sale_id: str, datos: DevolucionCreate, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "ventas:cancel")
    db = get_db()
    if not ObjectId.is_valid(sale_id):
        raise HTTPException(status_code=404, detail="Venta no encontrada")
    oid = ObjectId(sale_id)
    sale = await db.ventas.find_one({"_id": oid})
    if not sale:
        raise HTTPException(status_code=404, detail="Venta no encontrada")
    if sale["estado"] != "completada":
        raise HTTPException(status_code=400, detail="La venta está cancelada: no se puede devolver")
    motivo = (datos.motivo or "").strip()
    if not motivo:
        raise HTTPException(status_code=400, detail="Escribí el motivo de la devolución")

    sucursal = sale.get("sucursal", "sucursal_1")
    caja = await db.cajas.find_one({"estado": "abierta", "sucursal": sucursal})
    if not caja:
        raise HTTPException(
            status_code=400,
            detail="Para registrar una devolución tiene que estar abierta la caja de la sucursal de la venta, "
                   "de donde sale el dinero.",
        )
    exigir_dueno_o_admin(caja, current_user, "registrar devoluciones en")

    items_venta = sale.get("items", [])
    elegidos, monto_calculado = elegir_devueltos(sale, datos.items)
    monto_calculado = round(monto_calculado, 2)
    ya_devuelto = sale.get("total_devuelto", 0) or 0
    # Tope: lo que pagó el cliente por las unidades que devuelve (y nunca más
    # de lo que queda de la venta). Se puede devolver menos, no más.
    maximo = round(min(monto_calculado, sale.get("total", 0) - ya_devuelto), 2)
    monto = maximo if datos.monto is None else round(datos.monto, 2)
    # Lo devuelto de cada producto (para los reportes por producto)
    for it in elegidos:
        original = items_venta[it["indice"]]
        parte = precio_pagado_unitario(sale, original) * it["cantidad"]
        it["monto"] = round(parte * (monto / monto_calculado), 2) if monto_calculado > 0 else 0
    if monto < 0 or monto > maximo + 0.01:
        raise HTTPException(
            status_code=400,
            detail=f"El monto a devolver tiene que estar entre $0 y {maximo:,.2f} (lo que pagó por esas unidades).".replace(",", "X").replace(".", ",").replace("X", "."),
        )
    # Medios por los que se devuelve: los elegidos o, si no vienen, los mismos
    # con que pagó (en proporción). En dólares, a la cotización de la venta.
    if datos.pagos is not None:
        cotizacion = cotizacion_de_venta(sale)
        if not cotizacion and any(p.metodo == USD and p.monto > 0 for p in datos.pagos):
            cotizacion = await cotizacion_venta(db)
        pagos = armar_pagos(datos.pagos, monto, cotizacion)
    elif datos.metodo:
        if datos.metodo not in METODOS_DEVOLUCION or datos.metodo == USD:
            raise HTTPException(status_code=400, detail="Elegí cómo se devuelve el dinero: efectivo, transferencia, débito o crédito")
        pagos = [{"metodo": datos.metodo, "monto": monto}] if monto > 0 else []
    else:
        pagos = reparto_sugerido(sale, monto)
        if any(p["metodo"] == USD and not p.get("cotizacion") for p in pagos):
            raise HTTPException(status_code=400, detail="No se sabe a qué cotización se cobraron los dólares: elegí los medios a mano")
    if monto > 0 and not pagos:
        raise HTTPException(status_code=400, detail="Elegí por qué medio se devuelve el dinero")
    if any(p["metodo"] == SALDO for p in pagos) and not sale.get("cliente_id"):
        raise HTTPException(status_code=400, detail="La venta no tiene cliente: no se puede devolver como saldo a favor")
    en_efectivo = sum(p["monto"] for p in pagos if p["metodo"] == "efectivo")
    await exigir_efectivo(db, caja, en_efectivo, "esta devolución")
    await exigir_dolares(db, caja, sum(p.get("usd", 0) for p in pagos if p["metodo"] == USD), "esta devolución")

    ahora = datetime.utcnow()
    numero = await get_next_number(db, "devoluciones", "D-")
    devolucion = {
        "numero": numero,
        "fecha": ahora,
        "items": elegidos,
        "monto": monto,
        "pagos": pagos,
        "metodo": pagos[0]["metodo"] if len(pagos) == 1 else ("varios" if pagos else "efectivo"),
        "motivo": motivo,
        "usuario_id": current_user["user_id"],
        "usuario_nombre": (await db.usuarios.find_one({"_id": ObjectId(current_user["user_id"])}, {"nombre": 1}) or {}).get("nombre", ""),
        "caja_id": str(caja["_id"]),
        "sucursal": sucursal,
    }
    # Solo si nadie registró otra devolución de esta venta mientras tanto
    cantidad_previa = len(sale.get("devoluciones", []))
    guardada = await db.ventas.update_one(
        {"_id": oid, "estado": "completada", f"devoluciones.{cantidad_previa}": {"$exists": False}},
        {"$push": {"devoluciones": devolucion}, "$set": {"total_devuelto": round(ya_devuelto + monto, 2)}},
    )
    if guardada.modified_count != 1:
        raise HTTPException(status_code=409, detail="La venta cambió mientras se registraba la devolución. Actualizá y volvé a intentar.")

    numero_venta = sale.get("numero_venta", "")
    for it in elegidos:
        if not it["vuelve_stock"]:
            continue
        await db.stock_movimientos.insert_one({
            "producto_id": it["producto_id"],
            "variante_nombre": it["variante_nombre"],
            "tipo": "entrada",
            "cantidad": it["cantidad"],
            "sucursal": sucursal,
            "motivo": "devolucion_venta",
            "referencia_id": sale_id,
            "notas": f"Devolución {numero} de la venta {numero_venta}",
            "usuario_id": current_user["user_id"],
            "fecha": ahora,
        })
        await aplicar_delta(db, it["producto_id"], it["variante_nombre"], sucursal, it["cantidad"])

    # Un egreso de caja por cada medio (como en la venta); el saldo a favor no sale de la caja
    egresos = []
    for p in pagos:
        if p["metodo"] == SALDO:
            await acreditar(db, sale["cliente_id"], p["monto"], f"Devolución {numero} de la venta {numero_venta}",
                            numero, sale_id, current_user["user_id"])
            continue
        egreso = {
            "tipo": "egreso",
            "monto": p["monto"],
            "motivo": f"Devolución {numero} — venta {numero_venta}",
            "metodo_pago": p["metodo"],
            "concepto": "devolucion_venta",
            "referencia_id": sale_id,
            "notas": motivo,
            "usuario_id": current_user["user_id"],
            "fecha": ahora,
        }
        if p["metodo"] == USD:
            egreso["monto_usd"] = p["usd"]
        egresos.append(egreso)
    if egresos:
        await db.cajas.update_one({"_id": caja["_id"]}, {"$push": {"movimientos": {"$each": egresos}}})

    detalle = ", ".join(f"{i['cantidad']} × {i['nombre_producto']}{'' if i['vuelve_stock'] else ' (no vuelve al stock)'}" for i in elegidos)
    await registrar_auditoria(
        db=db, usuario_id=current_user["user_id"], usuario_nombre=devolucion["usuario_nombre"],
        rol=current_user["role"], accion="devolucion", modulo="ventas",
        descripcion=f"Devolución {numero} de la venta {numero_venta}: {detalle}. Devuelto: {texto_pagos(pagos)}. Motivo: {motivo}",
    )
    return {"message": "Devolución registrada", "numero": numero, "monto": monto, "devolucion": devolucion}


# ── Cambio: el cliente entrega productos de la venta y se lleva otros ──
#
# Lo entregado vale lo que el cliente pagó por eso (C), que cubre su precio de
# lista (L_ret). Lo nuevo se cobra a precio de lista de hoy (L_new):
# - Si vale lo mismo o más, C cubre L_ret y la diferencia (L_new − L_ret) se
#   paga con un medio, con su descuento o recargo.
# - Si vale menos, de C se aplica la parte proporcional (C × L_new / L_ret) y
#   el resto se le devuelve al cliente o le queda como saldo a favor.
# En la venta original queda como una devolución de tipo "cambio" (con la
# venta nueva) y la venta nueva lleva "cambio_de". Lo aplicado no es dinero:
# no entra a la caja ni suma por medio de pago (ya se contó en la original).

@router.post("/{sale_id}/cambio")
async def registrar_cambio(sale_id: str, datos: CambioCreate, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "ventas:cancel")
    db = get_db()
    ya_hecho = await resultado_previo(db, datos.clave_idempotencia, "cambio")
    if ya_hecho:
        return ya_hecho
    if not ObjectId.is_valid(sale_id):
        raise HTTPException(status_code=404, detail="Venta no encontrada")
    oid = ObjectId(sale_id)
    sale = await db.ventas.find_one({"_id": oid})
    if not sale:
        raise HTTPException(status_code=404, detail="Venta no encontrada")
    if sale["estado"] != "completada":
        raise HTTPException(status_code=400, detail="La venta está cancelada: no se puede hacer un cambio")
    motivo = (datos.motivo or "").strip()
    if not motivo:
        raise HTTPException(status_code=400, detail="Escribí el motivo del cambio")
    if not datos.items_nuevos:
        raise HTTPException(status_code=400, detail="Elegí qué se lleva el cliente")

    sucursal = sale.get("sucursal", "sucursal_1")
    caja = await db.cajas.find_one({"estado": "abierta", "sucursal": sucursal})
    if not caja:
        raise HTTPException(
            status_code=400,
            detail="Para hacer un cambio tiene que estar abierta la caja de la sucursal de la venta.",
        )
    exigir_dueno_o_admin(caja, current_user, "hacer cambios en")

    # Lo que entrega: lo que pagó por eso (C) y su precio de lista (L_ret)
    elegidos, pagado = elegir_devueltos(sale, datos.items_devueltos)
    ya_devuelto = sale.get("total_devuelto", 0) or 0
    credito = redondear(min(pagado, sale.get("total", 0) - ya_devuelto))
    for it in elegidos:
        original = sale["items"][it["indice"]]
        parte = precio_pagado_unitario(sale, original) * it["cantidad"]
        it["monto"] = redondear(parte * credito / pagado) if pagado > 0 else 0
    lista_entregado = redondear(sum(sale["items"][i["indice"]]["precio_unitario"] * i["cantidad"] for i in elegidos))

    # Lo que se lleva, a precio de hoy (y con stock en la sucursal)
    items_finales = await preparar_items(db, datos.items_nuevos, sucursal)
    lista_nuevo = redondear(sum(i["subtotal"] for i in items_finales))

    if lista_nuevo >= lista_entregado - 0.005:
        aplicado, base_cambio, sobrante = credito, lista_entregado, 0.0
        if lista_nuevo > lista_entregado + 0.005 and not datos.pagos:
            raise HTTPException(status_code=400, detail="Elegí cómo paga el cliente la diferencia")
    else:
        aplicado = redondear(credito * lista_nuevo / lista_entregado) if lista_entregado > 0 else 0.0
        base_cambio, sobrante = lista_nuevo, redondear(credito - aplicado)
    previos = [{"metodo": CAMBIO, "monto": aplicado, "base": base_cambio}]

    cliente_id = sale.get("cliente_id") or datos.cliente_id
    if cliente_id and not (ObjectId.is_valid(cliente_id) and await db.clientes.find_one({"_id": ObjectId(cliente_id)}, {"_id": 1})):
        raise HTTPException(status_code=404, detail="Cliente no encontrado")
    venta_nueva = SaleCreate(
        cliente_id=cliente_id, items=[], total=datos.total, pagos=datos.pagos if lista_nuevo > lista_entregado + 0.005 else None,
        sucursal=sucursal, vendedor_id=datos.vendedor_id, notas=f"Cambio de la venta {sale.get('numero_venta', '')}",
    )
    (subtotal, descuento, interes, total, metodo_pago, pagos_venta,
     vuelto, cotizacion) = await calcular_cobro(db, venta_nueva, items_finales, previos)
    if abs(total - datos.total) > 0.01:
        raise HTTPException(
            status_code=409,
            detail=f"El total cambió porque se actualizaron los precios o los descuentos. Total actual: {formato_monto(total)}. Revisá el cambio y confirmá de nuevo.",
        )
    vendedor = await persona(db, datos.vendedor_id or current_user["user_id"], ROLES_VENDEDOR, "vendedor")

    # Lo aplicado consume lo que pagó con cada medio (para devoluciones futuras)
    por_cambio = [{**p, "por_cambio": True} for p in reparto_sugerido(sale, aplicado)]
    destino, pagos_sobrante = None, []
    if sobrante > 0.005:
        destino = datos.diferencia
        if destino == "saldo":
            if not cliente_id:
                raise HTTPException(status_code=400, detail="Para dejar saldo a favor elegí el cliente")
            pagos_sobrante = [{"metodo": SALDO, "monto": sobrante}]
        elif destino == "devolver":
            if datos.pagos_devolucion:
                cot = cotizacion_de_venta(sale)
                if not cot and any(p.metodo == USD and p.monto > 0 for p in datos.pagos_devolucion):
                    cot = await cotizacion_venta(db)
                pagos_sobrante = armar_pagos(datos.pagos_devolucion, sobrante, cot)
            else:
                resto = {**sale, "devoluciones": sale.get("devoluciones", []) + [{"pagos": por_cambio}]}
                pagos_sobrante = reparto_sugerido(resto, sobrante)
                if any(p["metodo"] == USD and not p.get("cotizacion") for p in pagos_sobrante):
                    raise HTTPException(status_code=400, detail="No se sabe a qué cotización se cobraron los dólares: elegí los medios a mano")
            if any(p["metodo"] == SALDO for p in pagos_sobrante) and not cliente_id:
                raise HTTPException(status_code=400, detail="La venta no tiene cliente: no se puede devolver como saldo a favor")
        else:
            raise HTTPException(status_code=400, detail="Lo nuevo vale menos: elegí si la diferencia se devuelve o queda como saldo a favor")
        await exigir_efectivo(db, caja, sum(p["monto"] for p in pagos_sobrante if p["metodo"] == "efectivo"), "este cambio")
        await exigir_dolares(db, caja, sum(p.get("usd", 0) for p in pagos_sobrante if p["metodo"] == USD), "este cambio")

    previa = await reclamar_clave(db, datos.clave_idempotencia, "cambio")
    if previa:
        return previa["resultado"]
    try:
        respuesta = await _guardar_cambio(
            db, sale, current_user, caja, sucursal, motivo, elegidos, credito, lista_entregado, lista_nuevo,
            aplicado, sobrante, destino, por_cambio, pagos_sobrante, cliente_id, venta_nueva, items_finales,
            (subtotal, descuento, interes, total, metodo_pago, pagos_venta, vuelto, cotizacion), vendedor,
        )
    except Exception:
        await liberar_clave(db, datos.clave_idempotencia, "cambio")
        raise
    await guardar_resultado(db, datos.clave_idempotencia, "cambio", respuesta)
    return respuesta


async def _guardar_cambio(db, sale, current_user, caja, sucursal, motivo, elegidos, credito, lista_entregado,
                          lista_nuevo, aplicado, sobrante, destino, por_cambio, pagos_sobrante, cliente_id,
                          venta_nueva, items_finales, cobro, vendedor):
    subtotal, descuento, interes, total, metodo_pago, pagos_venta, vuelto, cotizacion = cobro
    sale_id, numero_venta = str(sale["_id"]), sale.get("numero_venta", "")
    ahora = datetime.utcnow()
    numero = await get_next_number(db, "devoluciones", "D-")
    usuario_nombre = (await db.usuarios.find_one({"_id": ObjectId(current_user["user_id"])}, {"nombre": 1}) or {}).get("nombre", "")
    pagos = por_cambio + pagos_sobrante
    devolucion = {
        "numero": numero,
        "tipo": "cambio",
        "fecha": ahora,
        "items": elegidos,
        "monto": credito,
        "pagos": pagos,
        "metodo": "cambio",
        "motivo": motivo,
        "usuario_id": current_user["user_id"],
        "usuario_nombre": usuario_nombre,
        "caja_id": str(caja["_id"]),
        "sucursal": sucursal,
        "cambio": {
            "venta_id": None,
            "numero_venta": None,
            "items": [{k: i.get(k) for k in ("nombre_producto", "variante_nombre", "cantidad", "subtotal", "imeis")}
                      for i in items_finales],
            "lista_entregado": lista_entregado,
            "lista_nuevo": lista_nuevo,
            "aplicado": aplicado,
            # Lo que pagó de más el cliente (si lo nuevo valía más) o lo que se le devolvió / quedó a favor
            "cobrado": redondear(total - aplicado),
            "sobrante": sobrante,
            "destino": destino,
        },
    }
    # 1. En la venta original, solo si nadie registró otra devolución mientras tanto
    cantidad_previa = len(sale.get("devoluciones", []))
    guardada = await db.ventas.update_one(
        {"_id": sale["_id"], "estado": "completada", f"devoluciones.{cantidad_previa}": {"$exists": False}},
        {"$push": {"devoluciones": devolucion}, "$inc": {"total_devuelto": credito}},
    )
    if guardada.modified_count != 1:
        raise HTTPException(status_code=409, detail="La venta cambió mientras se registraba el cambio. Actualizá y volvé a intentar.")

    # 2. La venta nueva (descuenta el stock; si falla, se deshace el paso 1)
    try:
        nueva = await _registrar_venta(
            db, venta_nueva, current_user, items_finales, subtotal, descuento, interes, total, metodo_pago,
            pagos_venta, vuelto, cotizacion, caja, sucursal, vendedor,
            extra={"cambio_de": {"venta_id": sale_id, "numero_venta": numero_venta, "devolucion": numero}},
        )
    except Exception:
        await db.ventas.update_one(
            {"_id": sale["_id"]},
            {"$pull": {"devoluciones": {"numero": numero}}, "$inc": {"total_devuelto": -credito}},
        )
        raise
    await db.ventas.update_one(
        {"_id": sale["_id"], "devoluciones.numero": numero},
        {"$set": {"devoluciones.$.cambio.venta_id": nueva["id"], "devoluciones.$.cambio.numero_venta": nueva["numero_venta"]}},
    )

    # 3. Lo entregado vuelve al stock (salvo lo que vino fallado)
    for it in elegidos:
        if not it["vuelve_stock"]:
            continue
        await db.stock_movimientos.insert_one({
            "producto_id": it["producto_id"],
            "variante_nombre": it["variante_nombre"],
            "tipo": "entrada",
            "cantidad": it["cantidad"],
            "sucursal": sucursal,
            "motivo": "devolucion_venta",
            "referencia_id": sale_id,
            "notas": f"Cambio {numero} de la venta {numero_venta}",
            "usuario_id": current_user["user_id"],
            "fecha": ahora,
        })
        await aplicar_delta(db, it["producto_id"], it["variante_nombre"], sucursal, it["cantidad"])

    # 4. La diferencia a favor del cliente: saldo o egreso de caja por cada medio
    saldo_cliente = None
    egresos = []
    for p in pagos_sobrante:
        if p["metodo"] == SALDO:
            saldo_cliente = await acreditar(db, cliente_id, p["monto"], f"Cambio {numero} de la venta {numero_venta}",
                                            numero, sale_id, current_user["user_id"])
            continue
        egreso = {
            "tipo": "egreso",
            "monto": p["monto"],
            "motivo": f"Cambio {numero} — venta {numero_venta}",
            "metodo_pago": p["metodo"],
            "concepto": "devolucion_venta",
            "referencia_id": sale_id,
            "notas": motivo,
            "usuario_id": current_user["user_id"],
            "fecha": ahora,
        }
        if p["metodo"] == USD:
            egreso["monto_usd"] = p["usd"]
        egresos.append(egreso)
    if egresos:
        await db.cajas.update_one({"_id": caja["_id"]}, {"$push": {"movimientos": {"$each": egresos}}})

    entrega = ", ".join(f"{i['cantidad']} × {i['nombre_producto']}{'' if i['vuelve_stock'] else ' (no vuelve al stock)'}" for i in elegidos)
    lleva = ", ".join(f"{i['cantidad']} × {i['nombre_producto']}" for i in items_finales)
    if sobrante > 0.005:
        resultado = f"Diferencia a favor del cliente: {texto_pagos(pagos_sobrante)}"
    elif total - aplicado > 0.005:
        resultado = f"Pagó la diferencia: {formato_monto(redondear(total - aplicado))}"
    else:
        resultado = "Sin diferencia"
    await registrar_auditoria(
        db=db, usuario_id=current_user["user_id"], usuario_nombre=usuario_nombre,
        rol=current_user["role"], accion="cambio", modulo="ventas",
        descripcion=f"Cambio {numero} de la venta {numero_venta}: entrega {entrega}; se lleva {lleva} "
                    f"(venta {nueva['numero_venta']}). {resultado}. Motivo: {motivo}",
    )
    return {
        "message": "Cambio registrado",
        "numero": numero,
        "venta_nueva": nueva,
        "aplicado": aplicado,
        "sobrante": sobrante,
        "destino": destino,
        "devuelto": pagos_sobrante if destino == "devolver" else [],
        "saldo_cliente": saldo_cliente,
    }
