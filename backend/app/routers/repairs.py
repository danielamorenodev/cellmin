from fastapi import APIRouter, HTTPException, Depends
from app.database import get_db
from app.models.repair import RepairEdit, RepairCreate, RepairUpdate, Pago, EnvioEmail
from app.utils.envio_comprobantes import preparar_destino, enviar_orden
from app.utils.auth import get_current_user
from app.utils.permissions import check_permission
from bson import ObjectId
from datetime import datetime, timedelta
from app.utils.logger import registrar_auditoria
from app.utils.cajas import caja_propia, puede_sucursal, exigir_dueno_o_admin, nombre_sucursal
from app.utils.stock import validar_sucursal
from app.utils.efectivo import exigir_efectivo
from app.utils.tarjetas import datos_tarjeta, texto_tarjeta
from app.utils.personal import persona, ROLES_VENDEDOR, ROLES_TECNICO
from app.utils.marcas import registrar_marca_modelo
from app.utils.pagos import (
    METODOS_VALIDOS,
    USD,
    cotizacion_para_cobro,
    movimiento_vuelto,
    redondear,
)
from app.utils.cobro import config_cobro, factor_medio, redondear_cobro, tolerancia


def formato_pesos(n: float) -> str:
    return "$ " + f"{n:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")

router = APIRouter()

async def get_next_number(db) -> str:
    counter = await db.contadores.find_one_and_update(
        {"_id": "reparaciones"},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=True
    )
    return f"OR-{str(counter['seq']).zfill(4)}"

def format_repair(r, user=None):
    r["id"] = str(r["_id"])
    del r["_id"]
    if user is not None:
        ocultar_bloqueo(r, user)
    return r


# El código de desbloqueo del equipo es un dato sensible (Ley 25.326):
# solo lo ven el técnico y el administrador, y se borra al entregar el equipo.
ROLES_VEN_BLOQUEO = ("tecnico", "administrador")


def ocultar_bloqueo(r, user):
    equipo = r.get("equipo") or {}
    if equipo.get("bloqueo_valor") and user.get("role") not in ROLES_VEN_BLOQUEO:
        equipo["bloqueo_valor"] = None
        equipo["bloqueo_oculto"] = True
    return r


# Orden de los estados de una reparación: se avanza o se retrocede de a un paso
FLUJO_ESTADOS = ["en_diagnostico", "ingresada", "en_reparacion", "lista", "entregada"]
NOMBRE_ESTADO = {
    "en_diagnostico": "En diagnóstico", "ingresada": "Ingresada", "en_reparacion": "En reparación",
    "lista": "Lista para entregar", "entregada": "Entregada", "cancelada": "Cancelada",
}


def validar_cambio_estado(actual: str, nuevo: str):
    if actual in ("entregada", "cancelada"):
        raise HTTPException(status_code=400, detail=f"La orden ya está {NOMBRE_ESTADO[actual].lower()} y no puede cambiar de estado.")
    if nuevo not in FLUJO_ESTADOS:
        raise HTTPException(status_code=400, detail="Estado inválido")
    if abs(FLUJO_ESTADOS.index(nuevo) - FLUJO_ESTADOS.index(actual)) != 1:
        siguiente = FLUJO_ESTADOS[FLUJO_ESTADOS.index(actual) + 1]
        raise HTTPException(
            status_code=400,
            detail=f"No se pueden saltear estados: de «{NOMBRE_ESTADO[actual]}» se pasa a «{NOMBRE_ESTADO[siguiente]}».",
        )



async def planear_cobro(db, metodo: str, monto: float, saldo: float, tarjeta_id=None, cuotas=None,
                        aplicar_descuento: bool = False) -> dict:
    """Cómo se registra un cobro (seña o saldo) de una reparación.
    "monto" es lo que se cobra con ese medio (en "usd", los dólares recibidos).
    Cada medio aplica su descuento o recargo (Medios de pago; en crédito, el
    del plan): lo cobrado cubre (monto / factor) del saldo, que se lleva en
    precio de lista. Con dólares, lo que supere el saldo es vuelto en pesos.
    Devuelve "base" (lo que cubre del saldo), "monto" (lo cobrado, sin el
    recargo de la tarjeta, que va en "recargo"), "monto_caja" y "vuelto"."""
    cfg = await config_cobro(db)
    tarjeta = await datos_tarjeta(db, metodo, tarjeta_id, cuotas, 0)
    f, pct = factor_medio(metodo, cfg["ajustes"], tarjeta.get("recargo_pct", 0), aplicar_descuento=aplicar_descuento)
    vuelto = 0.0
    if metodo != USD:
        cobrado = redondear(monto)
        base = cobrado / f
        margen = tolerancia(cfg["redondeo"], metodo, pct) / f
        if base > saldo + margen:
            con_medio = redondear_cobro(saldo * f, cfg["redondeo"], metodo, pct)
            raise HTTPException(
                status_code=400,
                detail=f"El monto supera el saldo pendiente: con este medio el saldo se cobra {formato_pesos(con_medio)}",
            )
        if saldo - base <= margen:
            base = saldo  # lo que no da justo por el redondeo
        monto_caja = cobrado
        extra = {}
    else:
        cotizacion = await cotizacion_para_cobro(db)
        usd = redondear(monto)
        pesos = redondear(usd * cotizacion)
        base = pesos / f
        cobrado = pesos
        if base > saldo - 0.01:
            base = saldo
            cobrado = redondear(saldo * f)
            vuelto = redondear(pesos - cobrado) if pesos > cobrado + 0.01 else 0.0
        monto_caja = pesos
        extra = {"usd": usd, "cotizacion": cotizacion, "vuelto": vuelto}
    base = redondear(base)
    ajuste = redondear(cobrado - base)
    extra.update({"base": base, "ajuste_pct": pct, "ajuste": ajuste})
    if tarjeta:
        extra.update(tarjeta)
        # En crédito, lo que se suma por las cuotas va como recargo de la tarjeta
        extra["recargo"] = ajuste if metodo == "credito" else 0.0
    return {
        "base": base,
        "monto": base if metodo == "credito" else cobrado,
        "monto_caja": monto_caja,
        "vuelto": vuelto,
        "extra": extra,
    }


def movimientos_de_cobro(plan: dict, metodo: str, numero: str, repair_id: str, nota: str, usuario_id: str) -> list:
    """Movimientos de caja de un cobro: el ingreso y, si hubo, el vuelto."""
    ingreso = {
        "tipo": "ingreso",
        "monto": plan["monto_caja"],
        "motivo": f"Reparación {numero} — {metodo}" + (f" ({texto_tarjeta({**plan['extra'], 'metodo': metodo})})" if plan["extra"].get("tarjeta") else ""),
        "metodo_pago": metodo,
        "concepto": "reparacion",
        "referencia_id": repair_id,
        "notas": nota,
        "usuario_id": usuario_id,
        "fecha": datetime.utcnow(),
    }
    if plan["extra"].get("tarjeta"):
        ingreso.update({k: plan["extra"][k] for k in ("tarjeta", "cuotas", "recargo")})
    if metodo == USD:
        ingreso["monto_usd"] = plan["extra"]["usd"]
        ingreso["cotizacion"] = plan["extra"]["cotizacion"]
    movimientos = [ingreso]
    if plan["vuelto"] > 0:
        movimientos.append(movimiento_vuelto(plan["vuelto"], f"reparación {numero}", repair_id, usuario_id))
    return movimientos


def validar_fecha_estimada(valor):
    """Fecha estimada de entrega 'AAAA-MM-DD' (o None)."""
    if not valor:
        return None
    try:
        datetime.strptime(valor, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Fecha estimada de entrega inválida")
    return valor


def validar_bloqueo(equipo: dict) -> dict:
    """Normaliza y valida el bloqueo de pantalla del equipo."""
    tipo = equipo.get("bloqueo_tipo") or "ninguno"
    valor = (equipo.get("bloqueo_valor") or "").strip()

    if tipo == "ninguno":
        valor = None
    elif tipo == "patron":
        puntos = valor.split("-") if valor else []
        if (
            len(puntos) < 4
            or any(p not in "123456789" or len(p) != 1 for p in puntos)
            or len(set(puntos)) != len(puntos)
        ):
            raise HTTPException(
                status_code=400,
                detail="El patrón debe unir al menos 4 puntos distintos",
            )
    elif tipo == "pin":
        if not valor.isdigit() or not (4 <= len(valor) <= 16):
            raise HTTPException(status_code=400, detail="El PIN debe tener entre 4 y 16 números")
    elif tipo == "password":
        if not valor or len(valor) > 64:
            raise HTTPException(status_code=400, detail="Ingresá la contraseña del equipo (máximo 64 caracteres)")
    else:
        raise HTTPException(status_code=400, detail="Tipo de bloqueo inválido")

    equipo["bloqueo_tipo"] = tipo
    equipo["bloqueo_valor"] = valor
    return equipo


async def caja_abierta_del_usuario(db, current_user):
    """La caja que abrió el usuario: solo en ella puede registrar cobros."""
    return await caja_propia(db, current_user)


def limpiar_tipos(tipos: list) -> list:
    """Tipos de reparación de una orden: el precio queda redondeado y el de
    lista se guarda solo si se cambió a mano (para mostrar el original)."""
    for t in tipos:
        t["precio"] = redondear(t["precio"])
        if t.get("precio_lista") is None or abs(t["precio_lista"] - t["precio"]) < 0.005:
            t.pop("precio_lista", None)
    return tipos


@router.get("/")
async def get_repairs(current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "reparaciones:read")
    db = get_db()
    # Todas las que siguen en curso (nunca se pierde una del listado) y las
    # últimas 2000 terminadas (entregadas o canceladas)
    activas = await db.reparaciones.find({"estado": {"$nin": ["entregada", "cancelada"]}}).to_list(None)
    cerradas = await db.reparaciones.find({"estado": {"$in": ["entregada", "cancelada"]}}).sort(
        "fecha_ingreso", -1).limit(2000).to_list(None)
    repairs = sorted(activas + cerradas, key=lambda r: r.get("fecha_ingreso") or datetime.min, reverse=True)
    return [format_repair(r, current_user) for r in repairs]

@router.get("/pendientes")
async def get_pending_repairs(current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "reparaciones:read")
    db = get_db()
    repairs = await db.reparaciones.find({
        "estado": {"$in": ["en_diagnostico", "ingresada", "en_reparacion", "lista"]}
    }).sort("fecha_ingreso", -1).to_list(None)
    return [format_repair(r, current_user) for r in repairs]

@router.get("/{repair_id}")
async def get_repair(repair_id: str, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "reparaciones:read")
    db = get_db()
    if not ObjectId.is_valid(repair_id):
        raise HTTPException(status_code=404, detail="Reparación no encontrada")
    repair = await db.reparaciones.find_one({"_id": ObjectId(repair_id)})
    if not repair:
        raise HTTPException(status_code=404, detail="Reparación no encontrada")
    return format_repair(repair, current_user)

@router.post("/")
async def create_repair(repair: RepairCreate, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "reparaciones:create")
    db = get_db()

    data = repair.model_dump()
    sena = data.pop("sena", None)
    enviar = data.pop("enviar_email", False)
    email_dado = data.pop("email_destino", None)
    if not ObjectId.is_valid(data["cliente_id"]) or not await db.clientes.find_one({"_id": ObjectId(data["cliente_id"])}):
        raise HTTPException(status_code=400, detail="El cliente elegido no existe. Volvé a seleccionarlo.")
    if not data["equipo"].get("marca", "").strip() or not data["equipo"].get("modelo", "").strip():
        raise HTTPException(status_code=400, detail="Completá la marca y el modelo del equipo")
    # El email se valida antes de crear la orden
    destino = cliente_email = None
    if enviar:
        destino, cliente_email = await preparar_destino(db, data["cliente_id"], email_dado)
    data["equipo"] = validar_bloqueo(data["equipo"])
    data["equipo"]["marca"] = (data["equipo"].get("marca") or "").strip()
    data["equipo"]["modelo"] = (data["equipo"].get("modelo") or "").strip()
    data["fecha_estimada_entrega"] = validar_fecha_estimada(data.get("fecha_estimada_entrega"))
    # Quién tomó la orden: el elegido o quien la registra
    vendedor = await persona(db, data.pop("vendedor_id", None) or current_user["user_id"],
                             ROLES_VENDEDOR + ("tecnico",), "vendedor")
    data["vendedor_id"] = vendedor["id"]
    data["vendedor_nombre"] = vendedor["nombre"]
    # La orden queda en la sucursal de la caja del usuario (si tiene una abierta)
    mi_caja = await caja_propia(db, current_user)
    if mi_caja:
        data["sucursal"] = mi_caja["sucursal"]
    else:
        validar_sucursal(data["sucursal"])
        if not puede_sucursal(current_user, data["sucursal"]):
            raise HTTPException(status_code=403, detail="No tenés acceso a esa sucursal")
    data["tipos_reparacion"] = limpiar_tipos(data["tipos_reparacion"])
    precio_total = sum(t["precio"] for t in data["tipos_reparacion"])
    # Una orden nueva arranca en diagnóstico o, con presupuesto, ingresada (nunca más adelante)
    data["estado"] = "ingresada" if data["tipos_reparacion"] else "en_diagnostico"

    # Validar la seña ANTES de crear nada
    caja = None
    if sena:
        check_permission(current_user["role"], "reparaciones:pago")
        if precio_total <= 0:
            raise HTTPException(
                status_code=400,
                detail="No se puede cobrar una seña mientras la orden está en diagnóstico. Definí las reparaciones primero.",
            )
        if sena["metodo"] not in METODOS_VALIDOS:
            raise HTTPException(status_code=400, detail="Medio de pago inválido")
        if sena["monto"] <= 0:
            raise HTTPException(status_code=400, detail="La seña debe ser mayor a 0")
        caja = await caja_abierta_del_usuario(db, current_user)
        if not caja:
            raise HTTPException(status_code=400, detail="Debe haber una caja abierta para cobrar la seña")
        plan_sena = await planear_cobro(db, sena["metodo"], sena["monto"], precio_total,
                                        sena.get("tarjeta_id"), sena.get("cuotas"), sena.get("aplicar_descuento", False))

    numero = await get_next_number(db)
    pagos = []
    total_pagado = 0
    if sena:
        total_pagado = plan_sena["base"]
        pagos.append({
            "monto": plan_sena["monto"],
            "tipo": "total" if plan_sena["base"] >= precio_total - 0.005 else "seña",
            "metodo": sena["metodo"],
            **plan_sena["extra"],
            "usuario_id": current_user["user_id"],
            "fecha": datetime.utcnow(),
        })

    new_repair = {
        **data,
        "numero_orden": numero,
        "precio_total": precio_total,
        "pagos": pagos,
        "total_pagado": total_pagado,
        "saldo_pendiente": redondear(precio_total - total_pagado),
        "tecnico_id": None,
        "usuario_id": current_user["user_id"],
        "fecha_ingreso": datetime.utcnow(),
        "fecha_entrega": None,
        "fecha_vencimiento_garantia": None
    }
    result = await db.reparaciones.insert_one(new_repair)
    new_repair["_id"] = result.inserted_id
    # La marca y el modelo quedan en el catálogo para las próximas órdenes
    await registrar_marca_modelo(db, data["equipo"]["marca"], data["equipo"]["modelo"])

    if sena:
        await db.cajas.update_one(
            {"_id": caja["_id"]},
            {"$push": {"movimientos": {"$each": movimientos_de_cobro(
                plan_sena, sena["metodo"], numero, str(result.inserted_id),
                f"Seña de reparación {numero}", current_user["user_id"],
            )}}},
        )

    await registrar_auditoria(
        db=db,
        usuario_id=current_user["user_id"],
        usuario_nombre="",
        rol=current_user["role"],
        accion="crear",
        modulo="reparaciones",
        descripcion=f"Orden de reparación creada: {numero}"
    )

    envio = None
    if enviar:
        envio = await enviar_orden(db, new_repair, destino, cliente_email, current_user["user_id"])
    # Sin ocultar el bloqueo: quien crea la orden imprime la copia del técnico
    respuesta = format_repair(new_repair)
    respuesta["envio_email"] = envio
    return respuesta

@router.put("/{repair_id}")
async def update_repair(repair_id: str, repair: RepairUpdate, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "reparaciones:update_estado")
    db = get_db()
    update_data = {k: v for k, v in repair.dict().items() if v is not None}

    if not ObjectId.is_valid(repair_id):
        raise HTTPException(status_code=404, detail="Reparación no encontrada")
    repair_doc = await db.reparaciones.find_one({"_id": ObjectId(repair_id)})
    if not repair_doc:
        raise HTTPException(status_code=404, detail="Reparación no encontrada")
    if repair_doc.get("estado") in ("entregada", "cancelada"):
        raise HTTPException(status_code=400, detail=f"La orden ya está {NOMBRE_ESTADO[repair_doc['estado']].lower()} y no se puede modificar.")

    total_pagado = repair_doc.get("total_pagado", 0)
    precio_total = repair_doc.get("precio_total", 0)

    # Si se actualizan los tipos recalcular precio
    if "tipos_reparacion" in update_data:
        update_data["tipos_reparacion"] = limpiar_tipos(update_data["tipos_reparacion"])
        precio_total = sum(t["precio"] for t in update_data["tipos_reparacion"])
        if precio_total < total_pagado - 0.01:
            raise HTTPException(status_code=400, detail="El nuevo presupuesto no puede ser menor a lo que el cliente ya pagó.")
        update_data["precio_total"] = precio_total
        update_data["saldo_pendiente"] = redondear(precio_total - total_pagado)

    if "fecha_estimada_entrega" in update_data:
        update_data["fecha_estimada_entrega"] = validar_fecha_estimada(update_data["fecha_estimada_entrega"])
    # El técnico solo se registra al pasar a "En reparación"
    tecnico_elegido = update_data.pop("tecnico_id", None)

    nuevo_estado = update_data.get("estado")
    quitar = {}
    if nuevo_estado and nuevo_estado != repair_doc.get("estado"):
        validar_cambio_estado(repair_doc.get("estado", "en_diagnostico"), nuevo_estado)
        vuelve = FLUJO_ESTADOS.index(nuevo_estado) < FLUJO_ESTADOS.index(repair_doc.get("estado", "en_diagnostico"))
        # Si vuelve al taller ya no está lista: los reportes usan fecha_lista
        # para darla por terminada
        if vuelve and nuevo_estado != "lista":
            quitar["fecha_lista"] = ""

        # Al empezar la reparación se registra qué técnico la hace
        if nuevo_estado == "en_reparacion":
            if not tecnico_elegido and current_user["role"] == "tecnico":
                tecnico_elegido = current_user["user_id"]
            tecnico = await persona(db, tecnico_elegido, ROLES_TECNICO, "técnico")
            update_data["tecnico_id"] = tecnico["id"]
            update_data["tecnico_nombre"] = tecnico["nombre"]
            # Si vuelve desde «Lista», la reparación empezó antes: se conserva la fecha
            if not (vuelve and repair_doc.get("fecha_inicio_reparacion")):
                update_data["fecha_inicio_reparacion"] = datetime.utcnow()
        if nuevo_estado == "lista":
            update_data["fecha_lista"] = datetime.utcnow()

        # Para pasar a ingresada hacen falta tipos de reparación (presupuesto)
        if nuevo_estado == "ingresada" and not (update_data.get("tipos_reparacion") or repair_doc.get("tipos_reparacion")):
            raise HTTPException(status_code=400, detail="Debe seleccionar al menos un tipo de reparación antes de cambiar el estado")

        # Para entregar: permiso, cobro total, garantía y borrado del código de desbloqueo
        if nuevo_estado == "entregada":
            check_permission(current_user["role"], "reparaciones:entregar")
            saldo = precio_total - total_pagado
            if saldo > 0.01:
                monto = f"{saldo:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
                raise HTTPException(status_code=400, detail=f"No se puede entregar el equipo con saldo pendiente ($ {monto}). Registrá el cobro primero.")
            now = datetime.utcnow()
            update_data["fecha_entrega"] = now
            garantia_dias = update_data.get("garantia_dias", repair_doc.get("garantia_dias", 90))
            update_data["fecha_vencimiento_garantia"] = now + timedelta(days=garantia_dias)
            if (repair_doc.get("equipo") or {}).get("bloqueo_valor"):
                update_data["equipo.bloqueo_valor"] = None
                update_data["equipo.bloqueo_eliminado"] = True
    elif "estado" in update_data:
        del update_data["estado"]

    await db.reparaciones.update_one(
        {"_id": ObjectId(repair_id)}, {"$set": update_data, **({"$unset": quitar} if quitar else {})})
    updated = await db.reparaciones.find_one({"_id": ObjectId(repair_id)})

    await registrar_auditoria(
    db=db,
    usuario_id=current_user["user_id"],
    usuario_nombre="",
    rol=current_user["role"],
    accion="actualizar",
    modulo="reparaciones",
    descripcion=(
        f"Orden {repair_doc.get('numero_orden', '')}: "
        + (f"pasó a {NOMBRE_ESTADO.get(update_data['estado'], update_data['estado'])}"
           + (f" (técnico: {update_data['tecnico_nombre']})" if update_data.get("tecnico_nombre") else "")
           if update_data.get("estado") else "datos actualizados")
    )
    )

    return format_repair(updated, current_user)

@router.post("/{repair_id}/pago")
async def add_payment(repair_id: str, pago: Pago, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "reparaciones:pago")
    db = get_db()

    # Verificar caja abierta
    caja = await caja_propia(db, current_user)
    if not caja:
        raise HTTPException(status_code=400, detail="Para registrar el cobro necesitás tener tu caja abierta")

    if not ObjectId.is_valid(repair_id):
        raise HTTPException(status_code=404, detail="Reparación no encontrada")
    repair = await db.reparaciones.find_one({"_id": ObjectId(repair_id)})
    if not repair:
        raise HTTPException(status_code=404, detail="Reparación no encontrada")
    if repair.get("estado") == "cancelada":
        raise HTTPException(status_code=400, detail="La orden está cancelada")
    if pago.metodo not in METODOS_VALIDOS:
        raise HTTPException(status_code=400, detail="Medio de pago inválido")
    if pago.monto <= 0:
        raise HTTPException(status_code=400, detail="El monto debe ser mayor a 0")
    saldo_actual = repair.get("precio_total", 0) - repair.get("total_pagado", 0)
    if saldo_actual <= 0.01:
        raise HTTPException(status_code=400, detail="La orden no tiene saldo pendiente")
    plan = await planear_cobro(db, pago.metodo, pago.monto, saldo_actual, pago.tarjeta_id, pago.cuotas,
                               pago.aplicar_descuento)

    nuevo_pago = {
        "monto": plan["monto"],
        "tipo": pago.tipo,
        "metodo": pago.metodo,
        **plan["extra"],
        "usuario_id": current_user["user_id"],
        "fecha": datetime.utcnow()
    }
    total_pagado = redondear(repair.get("total_pagado", 0) + plan["base"])
    saldo = redondear(repair.get("precio_total", 0) - total_pagado)

    # Solo si nadie cobró mientras tanto (dos cobros a la vez no pueden pasar el total)
    actualizado = await db.reparaciones.update_one(
        {"_id": ObjectId(repair_id), "total_pagado": repair.get("total_pagado", 0),
         "estado": {"$ne": "cancelada"}},
        {
            "$push": {"pagos": nuevo_pago},
            "$set": {
                "total_pagado": total_pagado,
                "saldo_pendiente": saldo
            }
        }
    )
    if actualizado.modified_count != 1:
        raise HTTPException(status_code=409, detail="La orden cambió mientras se registraba el cobro. Actualizá y volvé a intentar.")

    # Registrar en caja (ingreso y, si hubo vuelto en pesos, su egreso)
    await db.cajas.update_one(
        {"_id": caja["_id"]},
        {"$push": {"movimientos": {"$each": movimientos_de_cobro(
            plan, pago.metodo, repair.get("numero_orden", ""), repair_id,
            f"Cobro de reparación {repair.get('numero_orden', '')}", current_user["user_id"],
        )}}},
    )

    return {"message": "Pago registrado", "total_pagado": total_pagado, "saldo_pendiente": saldo, "vuelto": plan["vuelto"]}

@router.post("/{repair_id}/email")
async def email_orden(repair_id: str, datos: EnvioEmail, current_user: dict = Depends(get_current_user)):
    """Envía (o reenvía) la orden al email del cliente o al indicado."""
    check_permission(current_user["role"], "reparaciones:read")
    db = get_db()
    if not ObjectId.is_valid(repair_id):
        raise HTTPException(status_code=404, detail="Reparación no encontrada")
    repair = await db.reparaciones.find_one({"_id": ObjectId(repair_id)})
    if not repair:
        raise HTTPException(status_code=404, detail="Reparación no encontrada")
    destino, cliente = await preparar_destino(db, repair.get("cliente_id"), datos.email)
    resultado = await enviar_orden(db, repair, destino, cliente, current_user["user_id"])
    if not resultado["enviado"]:
        raise HTTPException(status_code=502, detail=resultado["error"])
    return resultado


@router.get("/cliente/{cliente_id}")
async def get_repairs_by_client(cliente_id: str, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "reparaciones:read")
    db = get_db()
    repairs = await db.reparaciones.find(
        {"cliente_id": cliente_id}
    ).sort("fecha_ingreso", -1).to_list(None)
    return [format_repair(r, current_user) for r in repairs]

# Una orden se puede corregir hasta que empieza la reparación
ESTADOS_EDITABLES = ("en_diagnostico", "ingresada")
NOMBRES_BLOQUEO = {"ninguno": "sin bloqueo", "patron": "patrón", "pin": "PIN", "password": "contraseña"}


def _pesos(n) -> str:
    return "$ " + f"{n or 0:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


@router.put("/{repair_id}/editar")
async def editar_orden(repair_id: str, datos: RepairEdit, current_user: dict = Depends(get_current_user)):
    """Corrige los datos de una orden (cliente, equipo, reparaciones, etc.)
    mientras está en diagnóstico o ingresada. Lo pueden hacer todos los que
    registran órdenes. Cada cambio queda en el registro de actividad (sin el
    código de desbloqueo)."""
    check_permission(current_user["role"], "reparaciones:create")
    db = get_db()
    if not ObjectId.is_valid(repair_id):
        raise HTTPException(status_code=404, detail="Reparación no encontrada")
    orden = await db.reparaciones.find_one({"_id": ObjectId(repair_id)})
    if not orden:
        raise HTTPException(status_code=404, detail="Reparación no encontrada")
    if orden.get("estado") not in ESTADOS_EDITABLES:
        raise HTTPException(
            status_code=400,
            detail=f"La orden está «{NOMBRE_ESTADO.get(orden.get('estado'), orden.get('estado'))}»: "
                   "solo se puede editar antes de que empiece la reparación.",
        )

    if not ObjectId.is_valid(datos.cliente_id):
        raise HTTPException(status_code=400, detail="El cliente elegido no existe. Volvé a seleccionarlo.")
    cliente = await db.clientes.find_one({"_id": ObjectId(datos.cliente_id)})
    if not cliente:
        raise HTTPException(status_code=400, detail="El cliente elegido no existe. Volvé a seleccionarlo.")
    eq_ant = orden.get("equipo") or {}
    datos_equipo = datos.equipo.model_dump()
    # Quien no ve el código de desbloqueo (o no lo cambia) lo manda vacío: se conserva
    if (not (datos_equipo.get("bloqueo_valor") or "").strip()
            and (datos_equipo.get("bloqueo_tipo") or "ninguno") == (eq_ant.get("bloqueo_tipo") or "ninguno")
            and eq_ant.get("bloqueo_valor")):
        datos_equipo["bloqueo_valor"] = eq_ant["bloqueo_valor"]
    # Lo que no se edita acá (fotos, etc.) se mantiene
    equipo = {**eq_ant, **validar_bloqueo(datos_equipo)}
    equipo.pop("bloqueo_oculto", None)
    equipo["marca"] = (equipo.get("marca") or "").strip()
    equipo["modelo"] = (equipo.get("modelo") or "").strip()
    if not equipo["marca"] or not equipo["modelo"]:
        raise HTTPException(status_code=400, detail="Completá la marca y el modelo del equipo")
    fecha = validar_fecha_estimada(datos.fecha_estimada_entrega)
    tipos = limpiar_tipos([t.model_dump() for t in datos.tipos_reparacion])
    precio_total = redondear(sum(t["precio"] for t in tipos))
    total_pagado = orden.get("total_pagado", 0) or 0
    if precio_total < total_pagado - 0.01:
        raise HTTPException(
            status_code=400,
            detail=f"El presupuesto ({_pesos(precio_total)}) no puede ser menor a lo que el cliente ya pagó ({_pesos(total_pagado)}).",
        )
    if datos.vendedor_id and datos.vendedor_id != orden.get("vendedor_id"):
        vendedor = await persona(db, datos.vendedor_id, ROLES_VENDEDOR + ("tecnico",), "vendedor")
    else:
        vendedor = {"id": orden.get("vendedor_id"), "nombre": orden.get("vendedor_nombre")}

    nuevo = {
        "cliente_id": datos.cliente_id,
        "equipo": equipo,
        "vendedor_id": vendedor["id"],
        "vendedor_nombre": vendedor["nombre"],
        "fecha_estimada_entrega": fecha,
        "tipos_reparacion": tipos,
        "precio_total": precio_total,
        "saldo_pendiente": redondear(precio_total - total_pagado),
        "notas_internas": (datos.notas_internas or "").strip() or None,
        "garantia_dias": datos.garantia_dias,
        # Con reparaciones definidas queda ingresada; sin ellas, en diagnóstico
        "estado": "ingresada" if tipos else "en_diagnostico",
    }

    # Qué cambió (para el registro de actividad; el código de desbloqueo no se muestra)
    cambios = []
    if datos.cliente_id != orden.get("cliente_id"):
        anterior = await db.clientes.find_one({"_id": ObjectId(orden["cliente_id"])}) if ObjectId.is_valid(orden.get("cliente_id") or "") else None
        nombre = lambda c: f"{c.get('nombre', '')} {c.get('apellido', '') or ''}".strip() if c else "—"
        cambios.append(f"cliente: {nombre(anterior)} → {nombre(cliente)}")
    if (eq_ant.get("marca"), eq_ant.get("modelo")) != (equipo["marca"], equipo["modelo"]):
        cambios.append(f"equipo: {eq_ant.get('marca')} {eq_ant.get('modelo')} → {equipo['marca']} {equipo['modelo']}")
    if (eq_ant.get("imei") or None) != (equipo.get("imei") or None):
        cambios.append(f"IMEI: {eq_ant.get('imei') or '—'} → {equipo.get('imei') or '—'}")
    if (eq_ant.get("problema_descripcion") or "") != (equipo.get("problema_descripcion") or ""):
        cambios.append("falla descripta")
    if (eq_ant.get("bloqueo_tipo") or "ninguno", eq_ant.get("bloqueo_valor") or "") != (equipo.get("bloqueo_tipo") or "ninguno", equipo.get("bloqueo_valor") or ""):
        cambios.append(f"desbloqueo ({NOMBRES_BLOQUEO.get(equipo.get('bloqueo_tipo') or 'ninguno', equipo.get('bloqueo_tipo'))})")
    nombres_tipos = lambda ts: ", ".join(t["nombre"] for t in ts) or "sin definir"
    if [(t.get("tipo_id"), t.get("precio")) for t in orden.get("tipos_reparacion", [])] != [(t["tipo_id"], t["precio"]) for t in tipos]:
        cambios.append(f"reparaciones: {nombres_tipos(orden.get('tipos_reparacion', []))} ({_pesos(orden.get('precio_total'))})"
                       f" → {nombres_tipos(tipos)} ({_pesos(precio_total)})")
    if orden.get("fecha_estimada_entrega") != fecha:
        cambios.append(f"entrega estimada: {orden.get('fecha_estimada_entrega') or '—'} → {fecha or '—'}")
    if orden.get("garantia_dias") != datos.garantia_dias:
        cambios.append(f"garantía: {orden.get('garantia_dias')} → {datos.garantia_dias} días")
    if vendedor["id"] != orden.get("vendedor_id"):
        cambios.append(f"atendió: {orden.get('vendedor_nombre') or '—'} → {vendedor['nombre']}")
    if (orden.get("notas_internas") or None) != nuevo["notas_internas"]:
        cambios.append("notas internas")

    if not cambios:
        return format_repair(orden, current_user)

    await db.reparaciones.update_one({"_id": orden["_id"]}, {"$set": nuevo})
    await registrar_marca_modelo(db, equipo["marca"], equipo["modelo"])
    await registrar_auditoria(
        db=db,
        usuario_id=current_user["user_id"],
        rol=current_user["role"],
        accion="actualizar",
        modulo="reparaciones",
        descripcion=f"Orden {orden['numero_orden']} editada — " + "; ".join(cambios),
    )
    orden.update(nuevo)
    return format_repair(orden, current_user)


@router.put("/{repair_id}/cancelar")
async def cancel_repair(repair_id: str, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "reparaciones:update_estado")
    db = get_db()
    if not ObjectId.is_valid(repair_id):
        raise HTTPException(status_code=404, detail="Reparación no encontrada")
    repair = await db.reparaciones.find_one({"_id": ObjectId(repair_id)})
    if not repair:
        raise HTTPException(status_code=404, detail="Reparación no encontrada")
    if repair["estado"] == "entregada":
        raise HTTPException(status_code=400, detail="No se puede cancelar una reparación ya entregada")
    if repair["estado"] == "cancelada":
        raise HTTPException(status_code=400, detail="La orden ya está cancelada")

    # Si hay pagos cobrados se devuelven: egreso por cada pago, con su mismo
    # medio de pago, en la caja abierta de la sucursal de la orden (como las
    # ventas). La cancela quien abrió esa caja o un administrador.
    pagos = repair.get("pagos", [])
    total_devuelto = 0
    caja = None
    if pagos:
        sucursal = repair.get("sucursal", "sucursal_1")
        caja = await db.cajas.find_one({"estado": "abierta", "sucursal": sucursal})
        if not caja:
            raise HTTPException(
                status_code=400,
                detail=f"Esta orden tiene pagos cobrados. Para cancelarla tiene que estar abierta la caja de "
                       f"{nombre_sucursal(sucursal)}, donde se registra la devolución.",
            )
        exigir_dueno_o_admin(caja, current_user, "cancelar órdenes con pagos de")
        efectivo = sum(p["monto"] + (p.get("recargo") or 0) for p in pagos if p["metodo"] == "efectivo")
        await exigir_efectivo(db, caja, efectivo, "devolver el efectivo de esta orden")
    # Se marca cancelada solo si nadie la cambió mientras tanto: dos clics no devuelven dos veces
    marcada = await db.reparaciones.update_one(
        {"_id": ObjectId(repair_id), "estado": repair["estado"], "total_pagado": repair.get("total_pagado", 0)},
        {"$set": {"estado": "cancelada", "saldo_pendiente": 0, "fecha_cancelacion": datetime.utcnow()}},
    )
    if marcada.modified_count != 1:
        raise HTTPException(status_code=409, detail="La orden cambió mientras se cancelaba. Actualizá y revisá su estado.")
    if pagos:
        egresos = []
        for p in pagos:
            # Se devuelve por el mismo medio con el que se cobró. Lo cobrado en
            # dólares se descuenta del esperado en dólares; si hubo vuelto en
            # pesos, se revierte.
            # Con tarjeta se devuelve también el recargo de las cuotas
            monto_egreso = redondear(p["monto"] + (p.get("recargo") or 0))
            if p["metodo"] == USD and p.get("usd") is not None:
                monto_egreso = redondear(p["usd"] * p["cotizacion"])
            egreso = {
                "tipo": "egreso",
                "monto": monto_egreso,
                "motivo": f"Devolución orden {repair.get('numero_orden', '')} — {p['metodo']}",
                "metodo_pago": p["metodo"],
                "concepto": "devolucion_reparacion",
                "referencia_id": repair_id,
                "notas": f"Cancelación de la orden {repair.get('numero_orden', '')}",
                "usuario_id": current_user["user_id"],
                "fecha": datetime.utcnow(),
            }
            if p["metodo"] == USD and p.get("usd") is not None:
                egreso["monto_usd"] = p["usd"]
            egresos.append(egreso)
            if p.get("vuelto", 0) > 0:
                egresos.append({
                    "tipo": "ingreso",
                    "monto": p["vuelto"],
                    "motivo": f"Devolución orden {repair.get('numero_orden', '')} — vuelto devuelto",
                    "metodo_pago": "efectivo",
                    "concepto": "devolucion_reparacion",
                    "referencia_id": repair_id,
                    "notas": f"Se revierte el vuelto en pesos de la orden {repair.get('numero_orden', '')}",
                    "usuario_id": current_user["user_id"],
                    "fecha": datetime.utcnow(),
                })
            total_devuelto += p["monto"]
        await db.cajas.update_one({"_id": caja["_id"]}, {"$push": {"movimientos": {"$each": egresos}}})

    await db.reparaciones.update_one({"_id": ObjectId(repair_id)}, {"$set": {"total_devuelto": total_devuelto}})
    await registrar_auditoria(
        db=db, usuario_id=current_user["user_id"], usuario_nombre="", rol=current_user["role"],
        accion="cancelar", modulo="reparaciones",
        descripcion=f"Orden {repair.get('numero_orden', '')} cancelada. Devuelto: {total_devuelto}",
    )
    return {"message": "Reparación cancelada", "total_devuelto": total_devuelto}
