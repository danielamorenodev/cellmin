"""Nombre de usuario para ingresar al sistema (en lugar del email).
Minúsculas, de 3 a 30 caracteres: letras, números, punto, guion y guion bajo,
sin espacios ni tildes. Se compara sin distinguir mayúsculas."""
import re
import unicodedata

PATRON = re.compile(r"^[a-z0-9._-]{3,30}$")
MENSAJE = ("El usuario tiene que tener entre 3 y 30 caracteres: letras sin tilde, "
           "números, punto, guion o guion bajo, sin espacios")


def normalizar_usuario(texto: str) -> str:
    return (texto or "").strip().lower()


def validar_usuario(texto: str) -> str:
    """Devuelve el usuario normalizado o ValueError con un mensaje claro."""
    usuario = normalizar_usuario(texto)
    if not PATRON.match(usuario):
        raise ValueError(MENSAJE)
    return usuario


def filtro_usuario(texto: str) -> dict:
    """Para buscar en la base: igual, sin distinguir mayúsculas ni espacios."""
    return {"$regex": f"^{re.escape(normalizar_usuario(texto))}$", "$options": "i"}


def _base_desde(texto: str) -> str:
    """'Julián.Pérez@x.com' -> 'julian.perez' (para usuarios que solo tenían email)."""
    texto = (texto or "").split("@")[0]
    texto = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode().lower()
    texto = re.sub(r"[^a-z0-9._-]+", "", texto.replace(" ", "."))[:30]
    return texto if len(texto) >= 3 else (texto + "usuario")[:30]


async def asignar_usuarios_faltantes(db):
    """Migración: cada usuario que solo tenía email recibe un nombre de usuario
    (lo de antes de la @; si se repite, con un número al final)."""
    usados = {u["usuario"] for u in await db.usuarios.find({"usuario": {"$exists": True}}, {"usuario": 1}).to_list(None)}
    faltan = await db.usuarios.find({"usuario": {"$exists": False}}).sort("_id", 1).to_list(None)
    for u in faltan:
        base = _base_desde(u.get("email") or u.get("nombre") or "usuario")
        candidato, n = base, 2
        while candidato in usados:
            sufijo = str(n)
            candidato = base[: 30 - len(sufijo)] + sufijo
            n += 1
        usados.add(candidato)
        await db.usuarios.update_one({"_id": u["_id"]}, {"$set": {"usuario": candidato}})
    try:
        await db.usuarios.create_index("usuario", unique=True, sparse=True)
    except Exception:
        pass
