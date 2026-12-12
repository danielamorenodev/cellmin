"""Saldo a favor de los clientes.

Se genera cuando en un cambio el cliente se lleva algo de menor valor y
elige dejar la diferencia (o cuando una devolución se hace como saldo), y
se usa para pagar parte de una venta. El saldo está en el cliente
("saldo_a_favor") y cada movimiento queda en "saldos_clientes" (historial).
El saldo no es dinero de la caja: no entra ni sale de ninguna."""
from datetime import datetime

from bson import ObjectId
from pymongo import ReturnDocument

from app.utils.pagos import redondear

COLECCION = "saldos_clientes"


async def saldo_de(db, cliente_id: str) -> float:
    if not cliente_id or not ObjectId.is_valid(cliente_id):
        return 0.0
    c = await db.clientes.find_one({"_id": ObjectId(cliente_id)}, {"saldo_a_favor": 1})
    return redondear((c or {}).get("saldo_a_favor", 0) or 0)


async def _mover(db, cliente_id, monto, concepto, referencia, referencia_id, usuario_id, condicion=None):
    filtro = {"_id": ObjectId(cliente_id), **(condicion or {})}
    doc = await db.clientes.find_one_and_update(
        filtro, {"$inc": {"saldo_a_favor": redondear(monto)}}, return_document=ReturnDocument.AFTER,
    )
    if not doc:
        return None
    saldo = redondear(doc.get("saldo_a_favor", 0) or 0)
    await db[COLECCION].insert_one({
        "cliente_id": cliente_id,
        "fecha": datetime.utcnow(),
        "monto": redondear(monto),
        "saldo": saldo,
        "concepto": concepto,
        "referencia": referencia,
        "referencia_id": referencia_id,
        "usuario_id": usuario_id,
    })
    return saldo


async def acreditar(db, cliente_id, monto, concepto, referencia, referencia_id, usuario_id):
    """Suma saldo a favor. Devuelve el saldo resultante."""
    return await _mover(db, cliente_id, abs(monto), concepto, referencia, referencia_id, usuario_id)


async def debitar(db, cliente_id, monto, concepto, referencia, referencia_id, usuario_id):
    """Resta saldo a favor solo si alcanza (atómico). None si no alcanza."""
    monto = abs(monto)
    return await _mover(db, cliente_id, -monto, concepto, referencia, referencia_id, usuario_id,
                        condicion={"saldo_a_favor": {"$gte": monto - 0.005}})
