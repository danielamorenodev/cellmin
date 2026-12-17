"""Descuentos y recargos por medio de pago aplicados al cobrar (ventas y reparaciones)."""
from tests.test_ventas_stock_caja import _producto, _abrir_caja


def _ajustes(client, admin, **valores):
    r = client.put("/api/precios/ajustes", headers=admin["headers"], json=valores)
    assert r.status_code == 200, r.text


def _venta(client, user, items, total, pagos):
    """items: [(producto, cantidad)]"""
    return client.post("/api/sales/", headers=user["headers"], json={
        "items": [{"producto_id": p["id"], "nombre_producto": p["nombre"], "cantidad": c,
                   "precio_unitario": p["precio_venta"], "subtotal": p["precio_venta"] * c} for p, c in items],
        "total": total, "pagos": pagos})


def _por_metodo(venta):
    return {p["metodo"]: p for p in venta["pagos"]}


def test_un_solo_medio_con_descuento_y_redondeo(client, admin, cajero):
    _ajustes(client, admin, efectivo=-10, transferencia=0, redondeo=10)
    p = _producto(client, admin, stock1=10, precio=33333)
    _abrir_caja(client, cajero)
    # 33.333 − 10 % = 29.999,70 → redondeado a los $ 10: 30.000
    r = _venta(client, cajero, [(p, 1)], 30000, [{"metodo": "efectivo", "aplicar_descuento": True, "monto": 50000}])
    assert r.status_code == 200, r.text
    v = client.get(f"/api/sales/{r.json()['id']}", headers=admin["headers"]).json()
    assert v["total"] == 30000 and v["subtotal"] == 33333 and v["descuento"] == 3333
    assert v["pagos"][0]["base"] == 33333 and v["pagos"][0]["ajuste_pct"] == -10
    # Sin ajuste no se redondea
    r = _venta(client, cajero, [(p, 1)], 33333, [{"metodo": "transferencia", "monto": 0}])
    assert r.status_code == 200, r.text


def test_pago_mixto_cada_medio_con_su_descuento(client, admin, cajero):
    _ajustes(client, admin, efectivo=-10, transferencia=-5, redondeo=10)
    p = _producto(client, admin, stock1=10, precio=50000)
    _abrir_caja(client, cajero)
    # Lista 100.000: $ 45.000 en efectivo cubren 50.000; los otros 50.000 por transferencia, 47.500
    r = _venta(client, cajero, [(p, 2)], 92500, [
        {"metodo": "efectivo", "aplicar_descuento": True, "monto": 45000}, {"metodo": "transferencia", "monto": 47500}])
    assert r.status_code == 200, r.text
    v = client.get(f"/api/sales/{r.json()['id']}", headers=admin["headers"]).json()
    pm = _por_metodo(v)
    assert pm["efectivo"]["base"] == 50000 and pm["transferencia"]["base"] == 50000
    assert v["descuento"] == 7500 and v["total"] == 92500
    # Falta: no alcanza
    r = _venta(client, cajero, [(p, 2)], 90000, [
        {"metodo": "efectivo", "aplicar_descuento": True, "monto": 45000}, {"metodo": "transferencia", "monto": 45000}])
    assert r.status_code == 400 and "faltan" in r.json()["detail"]
    # Sobra sin dólares
    r = _venta(client, cajero, [(p, 2)], 95000, [
        {"metodo": "efectivo", "aplicar_descuento": True, "monto": 45000}, {"metodo": "transferencia", "monto": 50000}])
    assert r.status_code == 400


def test_mixto_acepta_la_diferencia_del_redondeo(client, admin, cajero):
    _ajustes(client, admin, efectivo=-10, transferencia=-5, redondeo=100)
    p = _producto(client, admin, stock1=10, precio=33333)
    _abrir_caja(client, cajero)
    # 20.000 en efectivo cubren 22.222,22; faltan 11.110,78 de lista → transferencia 10.555,24 → redondeado 10.600
    r = _venta(client, cajero, [(p, 1)], 30600, [
        {"metodo": "efectivo", "aplicar_descuento": True, "monto": 20000}, {"metodo": "transferencia", "monto": 10600}])
    assert r.status_code == 200, r.text
    v = client.get(f"/api/sales/{r.json()['id']}", headers=admin["headers"]).json()
    assert round(sum(p["base"] for p in v["pagos"]), 2) == 33333


def test_productos_sin_descuento(client, admin, cajero):
    _ajustes(client, admin, efectivo=-10, debito=0, redondeo=0)
    con = _producto(client, admin, stock1=10, precio=10000, nombre="Funda")
    sin = _producto(client, admin, stock1=10, precio=10000, nombre="Oferta")
    r = client.put(f"/api/products/{sin['id']}", headers=admin["headers"], json={"sin_descuento_medio": True})
    assert r.status_code == 200 and r.json()["sin_descuento_medio"] is True
    _abrir_caja(client, cajero)
    # Solo el producto en oferta: sin descuento
    assert _venta(client, cajero, [(sin, 1)], 10000, [{"metodo": "efectivo", "aplicar_descuento": True, "monto": 10000}]).status_code == 200
    # Los dos: el 10 % se aplica solo a la mitad que sí lleva descuento → 19.000
    r = _venta(client, cajero, [(con, 1), (sin, 1)], 19000, [{"metodo": "efectivo", "aplicar_descuento": True, "monto": 19000}])
    assert r.status_code == 200, r.text


def test_credito_con_recargo_en_mixto(client, admin, cajero):
    _ajustes(client, admin, efectivo=-10, redondeo=10)
    t = client.post("/api/tarjetas/", headers=admin["headers"], json={
        "nombre": "Tarjeta Prueba", "planes": [{"cuotas": 1, "recargo": 0}, {"cuotas": 3, "recargo": 10}]}).json()
    p = _producto(client, admin, stock1=10, precio=10000)
    _abrir_caja(client, cajero)
    # Todo en 3 cuotas: 11.000
    r = _venta(client, cajero, [(p, 1)], 11000, [{"metodo": "credito", "monto": 0, "tarjeta_id": t["id"], "cuotas": 3}])
    assert r.status_code == 200, r.text
    # Mitad en efectivo (4.500 cubren 5.000) y mitad en 3 cuotas (5.500)
    r = _venta(client, cajero, [(p, 1)], 10000, [
        {"metodo": "efectivo", "aplicar_descuento": True, "monto": 4500}, {"metodo": "credito", "monto": 5500, "tarjeta_id": t["id"], "cuotas": 3}])
    assert r.status_code == 200, r.text
    v = client.get(f"/api/sales/{r.json()['id']}", headers=admin["headers"]).json()
    pm = _por_metodo(v)
    assert pm["credito"]["recargo"] == 500 and pm["credito"]["base"] == 5000 and v["recargo_tarjeta"] == 500
    assert v["descuento"] == 500


def test_dolares_con_su_propio_descuento_y_vuelto(client, admin, cajero):
    assert client.put("/api/cotizacion/", headers=admin["headers"], json={"valor": 1000}).status_code == 200
    _ajustes(client, admin, efectivo=-10, usd=-20, redondeo=10)
    p = _producto(client, admin, stock1=10, precio=10000)
    _abrir_caja(client, cajero)
    # En dólares: 10.000 − 20 % = 8.000 = US$ 8; paga US$ 10 → vuelto $ 2.000
    r = _venta(client, cajero, [(p, 1)], 8000, [{"metodo": "usd", "monto": 10}])
    assert r.status_code == 200, r.text
    assert r.json()["vuelto"] == 2000
    # Mixto: $ 4.500 en efectivo (cubren 5.000) + US$ 5 (5.000 pesos cubren 6.250; sobran 1.250 de lista = $ 1.000 de vuelto)
    r = _venta(client, cajero, [(p, 1)], 8500, [{"metodo": "efectivo", "aplicar_descuento": True, "monto": 4500}, {"metodo": "usd", "monto": 5}])
    assert r.status_code == 200, r.text
    assert r.json()["vuelto"] == 1000
    caja = client.get("/api/cash/actual", headers=cajero["headers"]).json()
    assert caja["esperado_usd"] == 15


def test_reparacion_cobro_con_descuento(client, admin, cajero, db):
    _ajustes(client, admin, efectivo=-10, transferencia=0, redondeo=10)
    _abrir_caja(client, cajero)
    c = client.post("/api/clients/", headers=cajero["headers"], json={"nombre": "Ana"}).json()
    o = client.post("/api/repairs/", headers=cajero["headers"], json={
        "cliente_id": c["id"], "equipo": {"marca": "Samsung", "modelo": "A10"},
        "tipos_reparacion": [{"tipo_id": "x", "nombre": "Pantalla", "precio": 20000}],
        "sena": {"monto": 9000, "metodo": "efectivo", "aplicar_descuento": True}}).json()
    # La seña de $ 9.000 en efectivo cubre 10.000 del total
    assert o["total_pagado"] == 10000 and o["saldo_pendiente"] == 10000
    # No se puede cobrar de más
    r = client.post(f"/api/repairs/{o['id']}/pago", headers=cajero["headers"], json={"monto": 12000, "tipo": "saldo", "metodo": "transferencia"})
    assert r.status_code == 400 and "$ 10.000,00" in r.json()["detail"]
    r = client.post(f"/api/repairs/{o['id']}/pago", headers=cajero["headers"], json={"monto": 10000, "tipo": "saldo", "metodo": "transferencia"})
    assert r.status_code == 200, r.text
    assert r.json()["saldo_pendiente"] == 0
    # Reporte: lo cobrado de verdad
    assert client.get("/api/reports/reparaciones", headers=admin["headers"]).json()["total_cobrado"] == 19000
    # Al cancelar se devuelve lo cobrado ($ 9.000 + $ 10.000)
    r = client.put(f"/api/repairs/{o['id']}/cancelar", headers=cajero["headers"])
    assert r.status_code == 200, r.text
    caja = client.get("/api/cash/actual", headers=cajero["headers"]).json()
    egresos = [m["monto"] for m in caja["movimientos"] if m.get("concepto") == "devolucion_reparacion"]
    assert sorted(egresos) == [9000, 10000]


def test_reparacion_redondeo_salda_la_orden(client, admin, cajero):
    _ajustes(client, admin, efectivo=-10, redondeo=10)
    _abrir_caja(client, cajero)
    c = client.post("/api/clients/", headers=cajero["headers"], json={"nombre": "Ana"}).json()
    o = client.post("/api/repairs/", headers=cajero["headers"], json={
        "cliente_id": c["id"], "equipo": {"marca": "Samsung", "modelo": "A10"},
        "tipos_reparacion": [{"tipo_id": "x", "nombre": "Pantalla", "precio": 33333}]}).json()
    # 33.333 − 10 % = 29.999,70 → se cobran $ 30.000 y la orden queda paga
    r = client.post(f"/api/repairs/{o['id']}/pago", headers=cajero["headers"], json={"monto": 30000, "tipo": "total", "metodo": "efectivo", "aplicar_descuento": True})
    assert r.status_code == 200, r.text
    assert r.json()["saldo_pendiente"] == 0


def test_devolucion_de_producto_sin_descuento(client, admin, cajero):
    _ajustes(client, admin, efectivo=-10, redondeo=0)
    con = _producto(client, admin, stock1=10, precio=10000, nombre="Funda")
    sin = _producto(client, admin, stock1=10, precio=10000, nombre="Oferta")
    client.put(f"/api/products/{sin['id']}", headers=admin["headers"], json={"sin_descuento_medio": True})
    _abrir_caja(client, cajero)
    r = _venta(client, cajero, [(con, 1), (sin, 1)], 19000, [{"metodo": "efectivo", "aplicar_descuento": True, "monto": 19000}])
    assert r.status_code == 200, r.text
    url = f"/api/sales/{r.json()['id']}/devolucion"
    # El producto sin descuento se pagó entero (10.000); el otro, con el 10 % (9.000)
    d = client.post(url, headers=cajero["headers"], json={"motivo": "x", "items": [{"indice": 1, "cantidad": 1}]})
    assert d.status_code == 200 and d.json()["monto"] == 10000, d.text
    d = client.post(url, headers=cajero["headers"], json={"motivo": "x", "items": [{"indice": 0, "cantidad": 1}]})
    assert d.status_code == 200 and d.json()["monto"] == 9000, d.text


def test_descuento_en_efectivo_es_opcional(client, admin, cajero):
    _ajustes(client, admin, efectivo=-10, transferencia=-5, redondeo=10)
    p = _producto(client, admin, stock1=10, precio=50000)
    _abrir_caja(client, cajero)
    # Sin marcarlo, el efectivo cobra precio de lista
    r = _venta(client, cajero, [(p, 1)], 50000, [{"metodo": "efectivo", "monto": 50000}])
    assert r.status_code == 200, r.text
    v = client.get(f"/api/sales/{r.json()['id']}", headers=admin["headers"]).json()
    assert v["descuento"] == 0 and v["pagos"][0]["ajuste_pct"] == 0
    # Mixto: el efectivo sin descuento cubre lo mismo que cobra; la transferencia sigue con su −5 %
    r = _venta(client, cajero, [(p, 2)], 97500, [
        {"metodo": "efectivo", "monto": 50000}, {"metodo": "transferencia", "monto": 47500}])
    assert r.status_code == 200, r.text
    # Reparación: sin marcarlo, $ 9.000 en efectivo cubren $ 9.000
    c = client.post("/api/clients/", headers=cajero["headers"], json={"nombre": "Ana"}).json()
    o = client.post("/api/repairs/", headers=cajero["headers"], json={
        "cliente_id": c["id"], "equipo": {"marca": "Samsung", "modelo": "A10"},
        "tipos_reparacion": [{"tipo_id": "x", "nombre": "Pantalla", "precio": 20000}],
        "sena": {"monto": 9000, "metodo": "efectivo"}}).json()
    assert o["total_pagado"] == 9000 and o["saldo_pendiente"] == 11000
    r = client.post(f"/api/repairs/{o['id']}/pago", headers=cajero["headers"],
                    json={"monto": 9900, "tipo": "saldo", "metodo": "efectivo", "aplicar_descuento": True})
    assert r.status_code == 200, r.text
    assert r.json()["saldo_pendiente"] == 0
