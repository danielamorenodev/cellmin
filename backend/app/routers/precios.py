"""Descuentos y recargos por medio de pago, para la lista de precios.

Se guarda un % por medio (en la colección "configuracion"): negativo es
descuento y positivo, recargo, sobre el precio de lista. El crédito usa los
planes de cuotas de cada tarjeta (Medios de pago). Lo edita el administrador;
lo leen todos los que ven la lista de precios."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.database import get_db
from app.utils.auth import get_current_user
from app.utils.logger import registrar_auditoria
from app.utils.permissions import check_permission

router = APIRouter()

DOC_ID = "ajustes_medios_pago"
MEDIOS = ("efectivo", "transferencia", "debito")
NOMBRES = {"efectivo": "Efectivo", "transferencia": "Transferencia", "debito": "Débito"}


class Ajustes(BaseModel):
    # % sobre el precio de lista: -10 = 10 % de descuento, 5 = 5 % de recargo
    efectivo: float = Field(default=0, ge=-90, le=300)
    transferencia: float = Field(default=0, ge=-90, le=300)
    debito: float = Field(default=0, ge=-90, le=300)


async def leer_ajustes(db) -> dict:
    doc = await db.configuracion.find_one({"_id": DOC_ID}) or {}
    return {m: float(doc.get(m, 0) or 0) for m in MEDIOS}


def _texto(pct: float) -> str:
    if not pct:
        return "sin ajuste"
    return f"{abs(pct):g} % de {'descuento' if pct < 0 else 'recargo'}"


@router.get("/ajustes")
async def ver_ajustes(current_user: dict = Depends(get_current_user)):
    return await leer_ajustes(get_db())


@router.put("/ajustes")
async def guardar_ajustes(datos: Ajustes, current_user: dict = Depends(get_current_user)):
    check_permission(current_user["role"], "*")
    db = get_db()
    nuevos = {m: round(getattr(datos, m), 2) for m in MEDIOS}
    anteriores = await leer_ajustes(db)
    await db.configuracion.update_one({"_id": DOC_ID}, {"$set": nuevos}, upsert=True)
    cambios = [f"{NOMBRES[m]}: {_texto(anteriores[m])} → {_texto(nuevos[m])}"
               for m in MEDIOS if anteriores[m] != nuevos[m]]
    if cambios:
        await registrar_auditoria(
            db=db, usuario_id=current_user["user_id"], rol=current_user["role"],
            accion="actualizar", modulo="precios",
            descripcion="Descuentos por medio de pago — " + "; ".join(cambios),
            dato_anterior=anteriores, dato_nuevo=nuevos,
        )
    return nuevos
