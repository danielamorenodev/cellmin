"""Precio cambiado a mano al crear una venta u orden, y notas de los movimientos (stock y caja) que se pueden leer después."""
from tests.test_cobro_medios import _ajustes
from tests.test_editar_orden import _cliente, _orden
from tests.test_ventas_stock_caja import _abrir_caja, _producto


def _vender(client, user, producto, precio, cantidad=1, total=None, pagos=None):
    return client.post("/api/sales/", headers=user["headers"], json={
        "items": [{"producto_id": producto["id"], "nombre_producto": producto["nombre"],
                   "cantidad": cantidad, "precio_unitario": precio, "subtotal": precio * cantidad,
                   "precio_editado": precio}],
        "total": precio * cantidad if total is None else total,
        "pagos": pagos or [{"metodo": "efectivo", "monto": 0}]})


def test_cualquier_vendedor_cambia_el_precio_y_queda_el_de_lista(client, admin, vendedor, db):
    p = _producto(client, admin, precio=10000)
    _abrir_caja(client, admin)
    # El vendedor vende en la caja abierta de su sucursal
    r = _vender(client, vendedor, p, 8000, cantidad=2)
    assert r.status_code == 200, r.text
    venta = client.portal.call(db.ventas.find_one, {})
    item = venta["items"][0]
    assert item["precio_unitario"] == 8000 and item["subtotal"] == 16000
    assert item["precio_lista"] == 10000
    assert venta["total"] == 16000


def test_precio_igual_al_de_lista_no_se_marca(client, admin, cajero, db):
    p = _producto(client, admin, precio=10000)
    _abrir_caja(client, cajero)
    assert _vender(client, cajero, p, 10000).status_code == 200
    assert "precio_lista" not in client.portal.call(db.ventas.find_one, {})["items"][0]


def test_el_descuento_del_medio_va_sobre_el_precio_nuevo(client, admin, cajero, db):
    _ajustes(client, admin, efectivo=-10, transferencia=0, redondeo=10)
    p = _producto(client, admin, precio=10000)
    _abrir_caja(client, cajero)
    r = _vender(client, cajero, p, 12000, total=10800,
                pagos=[{"metodo": "efectivo", "monto": 0, "aplicar_descuento": True}])
    assert r.status_code == 200, r.text
    assert client.portal.call(db.ventas.find_one, {})["total"] == 10800


def test_precio_cero_o_negativo_no_se_acepta(client, admin, cajero):
    p = _producto(client, admin, precio=10000)
    _abrir_caja(client, cajero)
    assert _vender(client, cajero, p, 0).status_code == 422


def test_orden_guarda_el_precio_de_lista_si_se_cambio(client, cajero, db):
    c = _cliente(client, cajero)
    o = _orden(client, cajero, c, tipos_reparacion=[
        {"tipo_id": "x", "nombre": "Pantalla", "precio": 18000, "precio_lista": 20000},
        {"tipo_id": "y", "nombre": "Batería", "precio": 9000, "precio_lista": 9000}])
    orden = client.portal.call(db.reparaciones.find_one, {})
    assert orden["precio_total"] == 27000
    assert orden["tipos_reparacion"][0]["precio_lista"] == 20000
    assert "precio_lista" not in orden["tipos_reparacion"][1]
    assert o["numero_orden"]


# ── Notas de movimientos ─────────────────────────────────────────────────

def test_la_nota_del_movimiento_de_stock_se_puede_leer(client, admin):
    from tests.test_ventas_stock_caja import _producto as crear
    p = crear(client, admin)
    r = client.post("/api/stock/movimiento", headers=admin["headers"], json={
        "producto_id": p["id"], "tipo": "salida", "cantidad": 1, "sucursal": "sucursal_1",
        "motivo": "perdida", "notas": "Se cayó del mostrador"})
    assert r.status_code == 200, r.text
    movs = client.get("/api/stock/", headers=admin["headers"]).json()
    mov = next(m for m in movs if m["motivo"] == "perdida")
    assert mov["notas"] == "Se cayó del mostrador"
    assert mov["usuario_nombre"]


def test_la_nota_del_movimiento_de_caja_se_puede_leer(client, cajero):
    _abrir_caja(client, cajero)
    r = client.post("/api/cash/movimiento", headers=cajero["headers"], json={
        "tipo": "egreso", "monto": 500, "motivo": "Artículos de limpieza", "notas": "Ticket en el cajón"})
    assert r.status_code == 200, r.text
    caja = client.get("/api/cash/actual", headers=cajero["headers"]).json()
    mov = next(m for m in caja["movimientos_completos"] if m["descripcion"] == "Artículos de limpieza")
    assert mov["notas"] == "Ticket en el cajón"
