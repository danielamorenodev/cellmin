"""Descuentos y recargos por medio de pago (se aplican al cobrar ventas y
reparaciones, y se ven en la lista de precios).

Se guarda un % por medio (en la colección "configuracion"): negativo es
descuento y positivo, recargo, sobre el precio de lista. Los dólares en
billete son un medio aparte. El crédito usa los planes de cuotas de cada
tarjeta (Medios de pago). También se guarda a cuánto se redondea lo cobrado
cuando hay un ajuste. Lo edita el administrador; lo leen todos."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from app.database import get_db
from app.utils.auth import get_current_user
from app.utils.logger import registrar_auditoria
from app.utils.permissions import check_permission
from app.utils.cobro import DOC_ID, MEDIOS_AJUSTE as MEDIOS, REDONDEOS, config_cobro

router = APIRouter()

NOMBRES = {"efectivo": "Efectivo", "transferencia": "Transferencia", "debito": "Débito", "usd": "Dólares"}


class Ajustes(BaseModel):
    # % sobre el precio de lista: -10 = 10 % de descuento, 5 = 5 % de recargo
    efectivo: float = Field(default=0, ge=-90, le=300)
    transferencia: float = Field(default=0, ge=-90, le=300)
    debito: float = Field(default=0, ge=-90, le=300)
    usd: float = Field(default=0, ge=-90, le=300)
    # Lo cobrado con ajuste se redondea a estos pesos (0 = sin redondeo)
    redondeo: int = 10

    @field_validator("redondeo")
    @classmethod
    def redondeo_valido(cls, v):
        if v not in REDONDEOS:
            raise ValueError("El redondeo tiene que ser 0, 10, 100 o 1000")
        return v


async def leer_ajustes(db) -> dict:
    cfg = await config_cobro(db)
    return {**cfg["ajustes"], "redondeo": cfg["redondeo"]}


def _texto_redondeo(r: int) -> str:
    return "sin redondeo" if not r else f"a los $ {r:,}".replace(",", ".")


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
    nuevos = {**{m: round(getattr(datos, m), 2) for m in MEDIOS}, "redondeo": datos.redondeo}
    anteriores = await leer_ajustes(db)
    await db.configuracion.update_one({"_id": DOC_ID}, {"$set": nuevos}, upsert=True)
    cambios = [f"{NOMBRES[m]}: {_texto(anteriores[m])} → {_texto(nuevos[m])}"
               for m in MEDIOS if anteriores[m] != nuevos[m]]
    if anteriores["redondeo"] != nuevos["redondeo"]:
        cambios.append(f"Redondeo: {_texto_redondeo(anteriores['redondeo'])} → {_texto_redondeo(nuevos['redondeo'])}")
    if cambios:
        await registrar_auditoria(
            db=db, usuario_id=current_user["user_id"], rol=current_user["role"],
            accion="actualizar", modulo="precios",
            descripcion="Descuentos por medio de pago — " + "; ".join(cambios),
            dato_anterior=anteriores, dato_nuevo=nuevos,
        )
    return nuevos
