from pydantic import BaseModel, field_validator
from app.utils.nombre_usuario import validar_usuario
from typing import Optional, List
from datetime import datetime

ROLES = ("administrador", "cajero", "vendedor", "deposito", "tecnico")
SUCURSALES = ("sucursal_1", "sucursal_2")


def _validar_sucursales(v):
    if v is None:
        return v
    limpias = list(dict.fromkeys(v))  # sin repetidas, en el mismo orden
    if not limpias:
        raise ValueError("Elegí al menos una sucursal")
    invalidas = [s for s in limpias if s not in SUCURSALES]
    if invalidas:
        raise ValueError(f"Sucursal inválida: {', '.join(invalidas)}")
    return limpias


class UserCreate(BaseModel):
    nombre: str
    usuario: str  # con el que inicia sesión
    password: str
    rol: str  # administrador, cajero, vendedor, deposito, tecnico
    sucursales: List[str] = ["sucursal_1"]

    @field_validator("sucursales")
    @classmethod
    def sucursales_validas(cls, v):
        return _validar_sucursales(v)

    @field_validator("nombre")
    @classmethod
    def nombre_obligatorio(cls, v):
        if not v.strip():
            raise ValueError("El nombre es obligatorio")
        return v.strip()

    @field_validator("usuario")
    @classmethod
    def usuario_valido(cls, v):
        return validar_usuario(v)


class UserUpdate(BaseModel):
    nombre: Optional[str] = None
    usuario: Optional[str] = None
    password: Optional[str] = None
    rol: Optional[str] = None
    sucursales: Optional[List[str]] = None
    activo: Optional[bool] = None

    @field_validator("sucursales")
    @classmethod
    def sucursales_validas(cls, v):
        return _validar_sucursales(v)

    @field_validator("password", "nombre", mode="before")
    @classmethod
    def vacio_a_none(cls, v):
        # El formulario de edición manda "" si no se cambia la contraseña
        if isinstance(v, str) and not v.strip():
            return None
        return v

    @field_validator("usuario")
    @classmethod
    def usuario_valido(cls, v):
        return validar_usuario(v) if v is not None else v


class UserResponse(BaseModel):
    id: str
    nombre: str
    usuario: str
    rol: str
    sucursales: List[str]
    activo: bool
    fecha_creacion: datetime
