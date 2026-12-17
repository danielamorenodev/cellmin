"""Códigos de barras únicos: un código identifica un solo producto o una sola
variante (al escanear se elige por el código). Vacío está permitido."""
from bson import ObjectId
from fastapi import HTTPException


def _norm(codigo) -> str:
    return str(codigo or "").strip().lower()


def codigos_de(producto: dict) -> list:
    """[(código, nombre de la variante o None)] de un producto (sin vacíos)."""
    usos = []
    if _norm(producto.get("codigo_barras")):
        usos.append((str(producto["codigo_barras"]).strip(), None))
    for v in producto.get("variantes") or []:
        if _norm(v.get("codigo_barras")):
            usos.append((str(v["codigo_barras"]).strip(), v.get("nombre")))
    return usos


def _quien(producto: dict, variante) -> str:
    return f"{producto.get('nombre', '')}{f' — {variante}' if variante else ''}"


async def validar_codigos(db, producto: dict, excluir_id=None):
    """Que los códigos del producto no se repitan entre sí ni con los de otro
    producto o variante. "producto": como va a quedar guardado."""
    propios = codigos_de(producto)
    vistos = {}
    for codigo, variante in propios:
        clave = _norm(codigo)
        if clave in vistos:
            raise HTTPException(
                status_code=400,
                detail=f"El código de barras {codigo} está repetido en este producto "
                       f"({_quien(producto, vistos[clave])} y {_quien(producto, variante)})",
            )
        vistos[clave] = variante
    if not propios:
        return
    codigos = list({c for c, _ in propios})
    filtro = {"$or": [{"codigo_barras": {"$in": codigos}}, {"variantes.codigo_barras": {"$in": codigos}}]}
    if excluir_id:
        filtro["_id"] = {"$ne": ObjectId(excluir_id)}
    otro = await db.productos.find_one(filtro)
    if otro:
        for codigo, variante in codigos_de(otro):
            if _norm(codigo) in vistos:
                raise HTTPException(
                    status_code=400,
                    detail=f"El código de barras {codigo} ya lo usa «{_quien(otro, variante)}»"
                           f"{'' if otro.get('activo', True) else ' (desactivado)'}. Cada código identifica un solo producto.",
                )


async def codigos_repetidos(db) -> list:
    """Códigos cargados más de una vez (de antes de este control), para corregirlos."""
    usos = {}
    async for p in db.productos.find({}, {"nombre": 1, "codigo_barras": 1, "variantes": 1, "activo": 1}):
        for codigo, variante in codigos_de(p):
            usos.setdefault(_norm(codigo), []).append({
                "codigo": codigo,
                "producto_id": str(p["_id"]),
                "nombre": p.get("nombre", ""),
                "variante": variante,
                "activo": p.get("activo", True),
            })
    return [
        {"codigo": lista[0]["codigo"], "usos": lista}
        for lista in sorted(usos.values(), key=lambda l: l[0]["codigo"])
        if len(lista) > 1
    ]
