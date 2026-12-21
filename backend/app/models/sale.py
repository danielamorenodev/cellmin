from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime

class SaleItem(BaseModel):
    producto_id: str
    variante_nombre: Optional[str] = None
    nombre_producto: str
    cantidad: int
    precio_unitario: float
    subtotal: float
    # Precio cambiado a mano al vender (reemplaza al de lista de esa venta).
    # Si no viene, se usa el precio del producto.
    precio_editado: Optional[float] = Field(default=None, gt=0)
    # Celulares: un IMEI por unidad vendida (lo exige el producto con pide_imei)
    imeis: Optional[List[str]] = None

class PagoVenta(BaseModel):
    metodo: str  # efectivo, transferencia, debito, credito, usd
    monto: float = 0
    # Con débito o crédito: tarjeta elegida y, en crédito, cantidad de cuotas
    tarjeta_id: Optional[str] = None
    cuotas: Optional[int] = None
    # En efectivo: si se aplica el descuento configurado (es opcional)
    aplicar_descuento: bool = False

class SaleCreate(BaseModel):
    cliente_id: Optional[str] = None
    items: List[SaleItem]
    # El backend recalcula precios, descuento e interés. Estos valores del
    # frontend solo se usan para detectar que los precios cambiaron.
    descuento: float = 0
    total: float
    tipo_ajuste: str = "ninguno"  # ninguno, descuento, interes
    porcentaje_ajuste: float = 0
    metodo_pago: str = ""  # texto legado; si viene "pagos" se arma en el servidor
    pagos: Optional[List[PagoVenta]] = None
    sucursal: Optional[str] = None  # solo la usa el vendedor que pertenece a ambas sucursales
    notas: Optional[str] = None
    vendedor_id: Optional[str] = None  # quién vendió (si no viene, el usuario conectado)
    clave_idempotencia: Optional[str] = None  # evita duplicar la venta por doble envio
    # Enviar el ticket por email al registrar la venta
    enviar_email: bool = False
    email_destino: Optional[str] = None
    # Saldo a favor del cliente que se usa en esta venta (cubre ese monto del precio de lista)
    usar_saldo: float = Field(default=0, ge=0)

class SaleResponse(BaseModel):
    id: str
    numero_venta: str
    cliente_id: Optional[str]
    items: List[SaleItem]
    descuento: float
    total: float
    metodo_pago: str
    sucursal: str
    estado: str       # completada, cancelada
    usuario_id: str
    notas: Optional[str]
    fecha: datetime

# ── Devolución de una venta (de cualquier fecha) ──

class ItemDevolucion(BaseModel):
    indice: int                      # posición del producto en la venta
    cantidad: int
    vuelve_stock: bool = True        # False: vino fallado, no vuelve a la venta
    imeis: Optional[List[str]] = None  # celulares: cuáles se devuelven


class PagoDevolucion(BaseModel):
    metodo: str
    monto: float                     # en pesos; en "usd", en dólares


class DevolucionCreate(BaseModel):
    items: List[ItemDevolucion]
    # Medios por los que se devuelve el dinero. Si no vienen, por los mismos
    # con que pagó, en proporción. "metodo" (uno solo) queda por compatibilidad.
    pagos: Optional[List[PagoDevolucion]] = None
    metodo: Optional[str] = None
    monto: Optional[float] = None    # si no viene, lo proporcional de lo pagado
    motivo: Optional[str] = None     # obligatorio


# ── Cambio: el cliente entrega productos de una venta y se lleva otros ──

class ItemCambio(BaseModel):
    producto_id: str
    variante_nombre: Optional[str] = None
    cantidad: int = Field(ge=1)
    imeis: Optional[List[str]] = None


class CambioCreate(BaseModel):
    items_devueltos: List[ItemDevolucion]       # lo que entrega (de la venta)
    items_nuevos: List[ItemCambio]              # lo que se lleva
    motivo: str
    # Si lo nuevo vale más: cómo paga la diferencia
    pagos: Optional[List[PagoVenta]] = None
    # Si vale menos: "devolver" (por pagos_devolucion o, si no vienen, por los
    # mismos medios con que pagó) o "saldo" (queda a favor del cliente)
    diferencia: Optional[str] = None
    pagos_devolucion: Optional[List[PagoDevolucion]] = None
    cliente_id: Optional[str] = None            # para el saldo, si la venta no tenía cliente
    total: float                                # total esperado de la venta nueva (control)
    vendedor_id: Optional[str] = None
    clave_idempotencia: Optional[str] = None
