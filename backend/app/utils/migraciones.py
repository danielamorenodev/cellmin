"""Ajustes de datos que se aplican solos al arrancar el servidor.
Cada uno se puede ejecutar muchas veces sin cambiar el resultado."""


async def aplanar_categorias(db):
    """Las categorías dejaron de tener categoría padre: las subcategorías
    quedan como categorías comunes, con sus mismos productos."""
    await db.categorias.update_many(
        {"categoria_padre_id": {"$exists": True}},
        {"$unset": {"categoria_padre_id": ""}},
    )


async def indices_actividad(db):
    """El registro de actividad se borra solo después de un año."""
    try:
        await db.actividad.create_index("fecha", expireAfterSeconds=365 * 24 * 3600)
    except Exception:
        pass


# (colección, campos, opciones): índices de las consultas frecuentes y
# vencimiento de los registros temporales
INDICES = [
    # Claves contra el doble click: alcanza con unos días
    ("claves_idempotencia", [("fecha", 1)], {"expireAfterSeconds": 30 * 24 * 3600}),
    # Pedidos de recuperación de contraseña (el link vale 30 minutos)
    ("recuperaciones", [("fecha", 1)], {"expireAfterSeconds": 7 * 24 * 3600}),
    ("saldos_clientes", [("cliente_id", 1), ("fecha", -1)], {}),
    ("ventas", [("fecha", -1)], {}),
    ("ventas", [("caja_id", 1)], {}),
    ("reparaciones", [("fecha_ingreso", -1)], {}),
    ("stock_movimientos", [("fecha", -1)], {}),
    ("cajas", [("estado", 1), ("sucursal", 1)], {}),
    ("proveedor_movimientos", [("proveedor_id", 1), ("fecha", -1)], {}),
]


async def crear_indices(db):
    """Crea los índices que falten (si ya existen, no hace nada)."""
    for coleccion, campos, opciones in INDICES:
        try:
            await db[coleccion].create_index(campos, **opciones)
        except Exception:
            pass


async def aplicar_migraciones(db):
    await indices_actividad(db)
    await crear_indices(db)
    from app.utils.nombre_usuario import asignar_usuarios_faltantes
    await asignar_usuarios_faltantes(db)
    from app.utils.tarjetas import crear_tarjetas_iniciales
    await aplanar_categorias(db)
    await crear_tarjetas_iniciales(db)
    from app.utils.marcas import cargar_marcas_iniciales
    await cargar_marcas_iniciales(db)
