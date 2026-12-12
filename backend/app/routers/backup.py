from fastapi import APIRouter, Depends
from app.database import get_db
from app.utils.auth import get_current_user
from app.utils.permissions import check_permission
from datetime import datetime

router = APIRouter()

@router.get("/exportar")
async def export_backup(current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "*")
    db = get_db()
    colecciones = [
        "usuarios", "categorias", "productos", "clientes",
        "proveedores", "ventas", "compras", "cajas",
        "reparaciones", "stock_movimientos", "tipos_reparacion",
        "contadores", "configuracion", "cotizacion_historial",
        "tarjetas", "remitos", "marcas", "actividad",
        "proveedor_movimientos", "saldos_clientes",
    ]
    backup = {}
    for col in colecciones:
        docs = await db[col].find().to_list(None)  # sin límite: antes cortaba en 10.000
        backup[col] = [{**d, "_id": str(d["_id"])} for d in docs]
    backup["fecha_backup"] = datetime.utcnow().isoformat()
    return backup