from fastapi import APIRouter, HTTPException, Depends
from app.database import get_db
from app.models.client import ClientCreate, ClientUpdate
from app.utils.auth import get_current_user
from app.utils.permissions import check_permission
from app.utils.saldos import COLECCION as COLECCION_SALDOS
from bson import ObjectId
from datetime import datetime

router = APIRouter()


def _oid(client_id: str) -> ObjectId:
    if not ObjectId.is_valid(client_id):
        raise HTTPException(status_code=404, detail="Cliente no encontrado")
    return ObjectId(client_id)

def format_client(c):
    return {
        "id": str(c["_id"]),
        "nombre": c["nombre"],
        "apellido": c.get("apellido"),
        "dni": c.get("dni"),
        "telefono": c.get("telefono"),
        "email": c.get("email"),
        "direccion": c.get("direccion"),
        "activo": c.get("activo", True),
        "saldo_a_favor": round(c.get("saldo_a_favor", 0) or 0, 2),
        "fecha_creacion": c.get("fecha_creacion")
    }

@router.get("/")
async def get_clients(current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "clientes:read")
    db = get_db()
    if current_user["role"] == "administrador":
        clients = await db.clientes.find().to_list(None)
    else:
        clients = await db.clientes.find({"activo": True}).to_list(None)
    return [format_client(c) for c in clients]

@router.get("/{client_id}")
async def get_client(client_id: str, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "clientes:read")
    db = get_db()
    client = await db.clientes.find_one({"_id": _oid(client_id)})
    if not client:
        raise HTTPException(status_code=404, detail="Cliente no encontrado")
    return format_client(client)

@router.get("/{client_id}/saldo")
async def saldo_cliente(client_id: str, current_user: dict = Depends(get_current_user)):
    """Saldo a favor del cliente y sus movimientos (el más nuevo primero)."""
    check_permission(current_user["role"], "clientes:read")
    db = get_db()
    client = await db.clientes.find_one({"_id": _oid(client_id)}, {"saldo_a_favor": 1})
    if not client:
        raise HTTPException(status_code=404, detail="Cliente no encontrado")
    movimientos = await db[COLECCION_SALDOS].find({"cliente_id": client_id}).sort("fecha", -1).to_list(200)
    return {
        "saldo": round(client.get("saldo_a_favor", 0) or 0, 2),
        "movimientos": [{
            "fecha": m["fecha"], "monto": m["monto"], "saldo": m.get("saldo"),
            "concepto": m.get("concepto"), "referencia": m.get("referencia"), "referencia_id": m.get("referencia_id"),
        } for m in movimientos],
    }

@router.post("/")
async def create_client(client: ClientCreate, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "clientes:create")
    db = get_db()
    if client.dni:
        existing = await db.clientes.find_one({"dni": client.dni})
        if existing:
            raise HTTPException(status_code=400, detail=f"Ya existe un cliente con el DNI {client.dni}")
    new_client = {
        **client.model_dump(),
        "activo": True,
        "fecha_creacion": datetime.utcnow()
    }
    result = await db.clientes.insert_one(new_client)
    new_client["_id"] = result.inserted_id
    return format_client(new_client)

@router.put("/{client_id}")
async def update_client(client_id: str, client: ClientUpdate, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "clientes:create")
    db = get_db()
    _id = _oid(client_id)
    if not await db.clientes.find_one({"_id": _id}):
        raise HTTPException(status_code=404, detail="Cliente no encontrado")
    if client.dni:
        existing = await db.clientes.find_one({
            "dni": client.dni,
            "_id": {"$ne": _id}
        })
        if existing:
            raise HTTPException(status_code=400, detail=f"Ya existe un cliente con el DNI {client.dni}")
    # Solo los campos enviados. Un campo opcional enviado vacío se borra
    # (antes no se podía quitar el email o el teléfono de un cliente).
    update_data = client.model_dump(exclude_unset=True)
    for obligatorio in ("nombre", "activo"):
        if update_data.get(obligatorio) is None:
            update_data.pop(obligatorio, None)
    if update_data:
        await db.clientes.update_one({"_id": _id}, {"$set": update_data})
    updated = await db.clientes.find_one({"_id": _id})
    return format_client(updated)

@router.delete("/{client_id}")
async def delete_client(client_id: str, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "*")
    db = get_db()
    cliente = await db.clientes.find_one({"_id": _oid(client_id)})
    if not cliente:
        raise HTTPException(status_code=404, detail="Cliente no encontrado")
    nuevo_estado = not cliente.get("activo", True)
    await db.clientes.update_one({"_id": cliente["_id"]}, {"$set": {"activo": nuevo_estado}})
    return {"message": f"Cliente {'activado' if nuevo_estado else 'desactivado'} correctamente"}
