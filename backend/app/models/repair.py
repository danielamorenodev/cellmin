from pydantic import BaseModel, Field, field_validator
from typing import Optional, List
from datetime import datetime

from app.utils import validaciones

class Equipo(BaseModel):
    marca: str
    modelo: str
    imei: Optional[str] = None
    problema_descripcion: Optional[str] = None
    bloqueo_tipo: Optional[str] = "ninguno"  # ninguno, patron, password, pin
    bloqueo_valor: Optional[str] = None      # patron: "1-5-9-6" (puntos 1 a 9)

    @field_validator("imei", mode="before")
    @classmethod
    def imei_valido(cls, v):
        v = v.strip() if isinstance(v, str) else v
        return validaciones.imei(v or None)

class Sena(BaseModel):
    monto: float
    metodo: str  # efectivo, transferencia, debito, credito, usd
    tarjeta_id: Optional[str] = None
    cuotas: Optional[int] = None
    aplicar_descuento: bool = False  # en efectivo: el descuento es opcional

class TipoReparacionItem(BaseModel):
    tipo_id: str
    nombre: str
    precio: float = Field(ge=0)
    # Precio de la lista de tipos cuando se cambió a mano en la orden
    precio_lista: Optional[float] = Field(default=None, ge=0)

class Pago(BaseModel):
    monto: float
    tipo: str   # seña, saldo, total
    metodo: str # efectivo, transferencia, debito, credito, usd
    # Con débito o crédito: tarjeta elegida y, en crédito, cantidad de cuotas
    tarjeta_id: Optional[str] = None
    cuotas: Optional[int] = None
    aplicar_descuento: bool = False  # en efectivo: el descuento es opcional

class RepairCreate(BaseModel):
    cliente_id: str
    equipo: Equipo
    vendedor_id: Optional[str] = None             # quién tomó la orden (si no viene, el usuario conectado)
    fecha_estimada_entrega: Optional[str] = None  # "AAAA-MM-DD"
    tipos_reparacion: List[TipoReparacionItem] = []
    sucursal: str = "sucursal_1"
    notas_internas: Optional[str] = None
    garantia_dias: int = Field(default=90, ge=0, le=3650)
    estado: str = "en_diagnostico"
    sena: Optional[Sena] = None
    # Enviar la orden por email al crearla (al email escrito o al del cliente)
    enviar_email: bool = False
    email_destino: Optional[str] = None

class EnvioEmail(BaseModel):
    email: Optional[str] = None  # si no viene, el email del cliente


class RepairUpdate(BaseModel):
    estado: Optional[str] = None
    tipos_reparacion: Optional[List[TipoReparacionItem]] = None
    notas_internas: Optional[str] = None
    tecnico_id: Optional[str] = None
    garantia_dias: Optional[int] = Field(default=None, ge=0, le=3650)
    fecha_estimada_entrega: Optional[str] = None  # "AAAA-MM-DD"

class RepairEdit(BaseModel):
    """Corrección de una orden antes de que empiece la reparación (la
    sucursal no se cambia: para eso se cancela y se carga de nuevo)."""
    cliente_id: str
    equipo: Equipo
    vendedor_id: Optional[str] = None
    fecha_estimada_entrega: Optional[str] = None
    tipos_reparacion: List[TipoReparacionItem] = []
    notas_internas: Optional[str] = None
    garantia_dias: int = Field(default=90, ge=0, le=3650)


class RepairResponse(BaseModel):
    id: str
    numero_orden: str
    cliente_id: str
    equipo: Equipo
    estado: str
    tipos_reparacion: List[TipoReparacionItem]
    precio_total: float
    sucursal: str
    pagos: List[dict]
    total_pagado: float
    saldo_pendiente: float
    garantia_dias: int
    fecha_vencimiento_garantia: Optional[datetime]
    tecnico_id: Optional[str]
    notas_internas: Optional[str]
    usuario_id: str
    fecha_ingreso: datetime
    fecha_entrega: Optional[datetime]